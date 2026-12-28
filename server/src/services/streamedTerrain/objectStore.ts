import crypto from 'node:crypto'
import path from 'node:path'
import fs from 'fs-extra'

export interface TerrainStoredObject {
  key: string
  url: string
  sha256: string
  byteLength: number
}

export interface TerrainObjectStore {
  put(key: string, data: Uint8Array | string, contentType: string): Promise<TerrainStoredObject>
  getText(key: string): Promise<string>
  putCurrentDescriptor(assetId: string, descriptor: string): Promise<TerrainStoredObject>
  publicUrl(key: string): string
}

export interface TerrainReadableObjectStore extends TerrainObjectStore {
  getBytes(key: string): Promise<Uint8Array>
}

export class LocalTerrainObjectStore implements TerrainObjectStore {
  private readonly root: string
  private readonly publicRoot: string

  constructor(root: string, publicRoot: string) {
    this.root = path.resolve(root)
    this.publicRoot = publicRoot.replace(/\/+$/, '')
  }

  async put(key: string, data: Uint8Array | string, _contentType: string): Promise<TerrainStoredObject> {
    const safeKey = normalizeObjectKey(key)
    const target = path.resolve(this.root, safeKey)
    if (!target.startsWith(`${this.root}${path.sep}`)) {
      throw new Error('地形对象路径越界')
    }
    const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data)
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
    await fs.ensureDir(path.dirname(target))
    const temporary = `${target}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(temporary, bytes)
    await fs.move(temporary, target, { overwrite: true })
    return {
      key: safeKey,
      url: this.publicUrl(safeKey),
      sha256,
      byteLength: bytes.byteLength,
    }
  }

  async putCurrentDescriptor(assetId: string, descriptor: string): Promise<TerrainStoredObject> {
    return this.put(currentDescriptorKey(assetId), descriptor, 'application/json')
  }

  async getText(key: string): Promise<string> {
    const safeKey = normalizeObjectKey(key)
    const target = path.resolve(this.root, safeKey)
    if (!target.startsWith(`${this.root}${path.sep}`)) {
      throw new Error('地形对象路径越界')
    }
    return fs.readFile(target, 'utf8')
  }

  async getBytes(key: string): Promise<Uint8Array> {
    const safeKey = normalizeObjectKey(key)
    const target = path.resolve(this.root, safeKey)
    if (!target.startsWith(`${this.root}${path.sep}`)) {
      throw new Error('地形对象路径越界')
    }
    return fs.readFile(target)
  }

  publicUrl(key: string): string {
    const safeKey = normalizeObjectKey(key)
    const encoded = safeKey.split('/').map(encodeURIComponent).join('/')
    return `${this.publicRoot}/${encoded}`
  }
}

/**
 * Minimal S3-compatible immutable object adapter. It implements the subset
 * needed by terrain builds (PUT/GET with SigV4) without coupling the server to
 * one cloud vendor. Objects are public through the configured CDN/public root.
 */
export class S3TerrainObjectStore implements TerrainReadableObjectStore {
  private readonly endpoint: string
  private readonly bucket: string
  private readonly region: string
  private readonly accessKey: string
  private readonly secretKey: string
  private readonly publicRoot: string

  constructor(options: {
    endpoint: string
    bucket: string
    region: string
    accessKey: string
    secretKey: string
    publicRoot: string
  }) {
    this.endpoint = options.endpoint.replace(/\/+$/, '')
    this.bucket = options.bucket
    this.region = options.region
    this.accessKey = options.accessKey
    this.secretKey = options.secretKey
    this.publicRoot = options.publicRoot.replace(/\/+$/, '')
  }

  async put(key: string, data: Uint8Array | string, contentType: string): Promise<TerrainStoredObject> {
    const safeKey = normalizeObjectKey(key)
    const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data)
    const sha256 = hashHex(bytes)
    const response = await this.request('PUT', safeKey, bytes, contentType, sha256)
    if (!response.ok) {
      throw new Error(`S3 地形对象写入失败（${response.status}）：${safeKey}`)
    }
    return {
      key: safeKey,
      url: this.publicUrl(safeKey),
      sha256,
      byteLength: bytes.byteLength,
    }
  }

  async getBytes(key: string): Promise<Uint8Array> {
    const safeKey = normalizeObjectKey(key)
    const response = await this.request('GET', safeKey, new Uint8Array(), '', hashHex(new Uint8Array()))
    if (!response.ok) {
      throw new Error(`S3 地形对象读取失败（${response.status}）：${safeKey}`)
    }
    return new Uint8Array(await response.arrayBuffer())
  }

  async getText(key: string): Promise<string> {
    return new TextDecoder().decode(await this.getBytes(key))
  }

  async putCurrentDescriptor(assetId: string, descriptor: string): Promise<TerrainStoredObject> {
    return this.put(currentDescriptorKey(assetId), descriptor, 'application/json')
  }

  publicUrl(key: string): string {
    const safeKey = normalizeObjectKey(key)
    return `${this.publicRoot}/${safeKey.split('/').map(encodeURIComponent).join('/')}`
  }

  private objectUrl(key: string): URL {
    const encoded = key.split('/').map(encodeURIComponent).join('/')
    return new URL(`${this.endpoint}/${encodeURIComponent(this.bucket)}/${encoded}`)
  }

  private async request(
    method: string,
    key: string,
    body: Uint8Array,
    contentType: string,
    payloadHash: string,
  ): Promise<Response> {
    const url = this.objectUrl(key)
    const now = new Date()
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
    const date = amzDate.slice(0, 8)
    const headers = new Map<string, string>([
      ['host', url.host],
      ['x-amz-content-sha256', payloadHash],
      ['x-amz-date', amzDate],
    ])
    if (contentType) {
      headers.set('content-type', contentType)
    }
    const sortedHeaders = [...headers.entries()].sort(([a], [b]) => a.localeCompare(b))
    const signedHeaders = sortedHeaders.map(([name]) => name).join(';')
    const canonicalHeaders = sortedHeaders.map(([name, value]) => `${name}:${value.trim()}\n`).join('')
    const canonicalRequest = [
      method,
      url.pathname,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n')
    const scope = `${date}/${this.region}/s3/aws4_request`
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      hashHex(new TextEncoder().encode(canonicalRequest)),
    ].join('\n')
    const signingKey = deriveSigningKey(this.secretKey, date, this.region, 's3')
    const signature = hmacHex(signingKey, stringToSign)
    const requestHeaders: Record<string, string> = {
      Authorization: `AWS4-HMAC-SHA256 Credential=${this.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    }
    if (contentType) {
      requestHeaders['content-type'] = contentType
    }
    return fetch(url, {
      method,
      headers: requestHeaders,
      body: method === 'GET' || method === 'HEAD'
        ? undefined
        : Buffer.from(body),
    })
  }
}

export function createTerrainObjectStore(
  localRoot: string,
  localPublicRoot: string,
): TerrainReadableObjectStore {
  const endpoint = process.env.TERRAIN_S3_ENDPOINT?.trim()
  const bucket = process.env.TERRAIN_S3_BUCKET?.trim()
  const accessKey = process.env.TERRAIN_S3_ACCESS_KEY?.trim()
  const secretKey = process.env.TERRAIN_S3_SECRET_KEY?.trim()
  if (endpoint && bucket && accessKey && secretKey) {
    return new S3TerrainObjectStore({
      endpoint,
      bucket,
      region: process.env.TERRAIN_S3_REGION?.trim() || 'us-east-1',
      accessKey,
      secretKey,
      publicRoot: process.env.TERRAIN_S3_PUBLIC_URL?.trim()
        || `${endpoint.replace(/\/+$/, '')}/${encodeURIComponent(bucket)}`,
    })
  }
  return new LocalTerrainObjectStore(localRoot, localPublicRoot)
}

export function currentDescriptorKey(assetId: string): string {
  return `streamed-terrain/assets/${encodeURIComponent(assetId)}/current.hterrain`
}

function normalizeObjectKey(key: string): string {
  const normalized = key.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!normalized || normalized.split('/').some((segment) => segment === '..' || segment === '')) {
    throw new Error('无效的地形对象键')
  }
  return normalized
}

function hashHex(value: Uint8Array): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function hmac(key: string | Buffer, value: string): Buffer {
  return crypto.createHmac('sha256', key).update(value).digest()
}

function hmacHex(key: Buffer, value: string): string {
  return crypto.createHmac('sha256', key).update(value).digest('hex')
}

function deriveSigningKey(secret: string, date: string, region: string, service: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), service), 'aws4_request')
}
