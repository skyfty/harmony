<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { message } from 'ant-design-vue';
import {
  getRewardAdminBootstrap,
  getRewardAdminCoupons,
  postRewardAdmin,
  putRewardAdmin,
  type AdminRewardBootstrap,
} from '#/api/core/rewards';

const section = ref<'config' | 'publish' | 'staff' | 'coupons'>('config');
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const data = ref<AdminRewardBootstrap>({
  organizations: [], spots: [], stores: [], couponDefinitions: [], programs: [],
  rules: [], scenes: [], staff: [], assignments: [],
});
const coupons = ref<any[]>([]);
const latestInvite = ref('');

const organization = reactive({ name: '', code: '' });
const store = reactive({ organizationId: '', name: '' });
const spot = reactive({ organizationId: '', name: '' });
const definition = reactive({ organizationId: '', familyId: '', title: '', description: '', conditions: '' });
const program = reactive({
  couponDefinitionId: '', name: '', stockLimit: 100, perUserLimit: 1,
  storeIds: [] as string[], validityKind: 'relative' as 'relative' | 'fixed', days: 30, endsAt: '',
  startsAt: '',
});
const pool = reactive({ spotId: '', programIds: [] as string[] });
const publication = reactive({ spotId: '', pointIds: '', eventNames: '' });
const rule = reactive({
  spotId: '', sceneVersionId: '', eventKey: '', programId: '', quantity: 1,
  startsAt: '', endsAt: '',
});
const staff = reactive({ name: '' });
const assignment = reactive({ staffId: '', organizationId: '', storeIds: [] as string[] });

const activeScene = computed(() => data.value.scenes.find((item) => item.spotId === rule.spotId && item.status === 'active'));
const ruleEvents = computed(() => {
  if (!rule.spotId) return [];
  const scene = data.value.scenes.find((item) => item.id === rule.sceneVersionId);
  return [
    { key: 'system.all-checkins-completed', name: '完成全部打卡' },
    ...((scene?.namedEvents ?? []).map((entry: any) => ({ key: entry.key, name: entry.name }))),
  ];
});
const programsForOrganization = computed(() => data.value.programs);

async function reload() {
  loading.value = true;
  error.value = '';
  try {
    data.value = await getRewardAdminBootstrap();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

async function run(action: () => Promise<unknown>, success: string) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await action();
    await reload();
    message.success(success);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '操作失败';
    message.error(error.value);
  } finally {
    busy.value = false;
  }
}

function iso(value: string) {
  return new Date(value).toISOString();
}

function createOrganization() {
  void run(() => postRewardAdmin('organizations', organization), '运营主体已创建');
}
function createStore() {
  void run(() => postRewardAdmin('stores', store), '门店已创建');
}
function createSpot() {
  void run(() => postRewardAdmin('spots', spot), '景点已创建');
}
function createDefinition() {
  void run(async () => {
    await postRewardAdmin('coupon-definitions/versions', definition);
    definition.familyId = '';
    definition.title = '';
    definition.description = '';
    definition.conditions = '';
  }, '券种版本已创建');
}
function versionDefinition(item: any) {
  Object.assign(definition, {
    organizationId: item.organizationId,
    familyId: item.familyId,
    title: item.title,
    description: item.description,
    conditions: item.conditions || '',
  });
}
function createProgram() {
  void run(() => postRewardAdmin('programs', {
    ...program,
    stockLimit: Number(program.stockLimit),
    perUserLimit: Number(program.perUserLimit),
    validity: program.validityKind === 'fixed'
      ? { kind: 'fixed', startsAt: iso(program.startsAt), endsAt: iso(program.endsAt) }
      : { kind: 'relative', days: Number(program.days) },
  }), '发放方案已创建');
}
function activateProgram(id: string, status: string) {
  void run(() => postRewardAdmin(`programs/${id}/status`, { status }), status === 'active' ? '发放方案已启用' : '状态已更新');
}
function saveSpotPool() {
  void run(() => putRewardAdmin(`spots/${pool.spotId}/pool`, { programIds: pool.programIds }), '景点可选券池已保存');
}
function selectPoolSpot(id: string) {
  pool.spotId = id;
  pool.programIds = [...(data.value.spots.find((item: any) => item.id === id)?.poolProgramIds ?? [])];
}
function publishScene() {
  const pointIds = publication.pointIds.split(',').map((item) => item.trim()).filter(Boolean);
  const namedEvents = publication.eventNames.split(/\r?\n/).map((item) => item.trim()).filter(Boolean).map((name) => ({
    key: name.normalize('NFKC').trim().toLowerCase(),
    name,
  }));
  void run(() => postRewardAdmin('scenes/publish', {
    spotId: publication.spotId,
    checkinPointIds: pointIds,
    namedEvents,
  }), '场景版本已发布，完成集合正在后台结算');
}
function createRule() {
  void run(() => postRewardAdmin('rules', {
    ...rule,
    quantity: Number(rule.quantity),
    startsAt: iso(rule.startsAt),
    endsAt: iso(rule.endsAt),
  }), '规则草稿已创建');
}
function setRuleStatus(id: string, status: string) {
  void run(() => postRewardAdmin(`rules/${id}/status`, { status }), '规则状态已更新');
}
function retrySettlement(id: string) {
  void run(() => postRewardAdmin(`scenes/${id}/settle`), '已重新开始结算');
}
function createStaff() {
  void run(async () => {
    const response = await postRewardAdmin<any>('staff', staff);
    latestInvite.value = response.inviteToken;
  }, '邀请已创建，请立即复制一次性令牌');
}
function saveAssignment() {
  void run(() => putRewardAdmin(`staff/${assignment.staffId}/assignment`, assignment), '门店授权已保存');
}
function selectTrainScene(spotId: string) {
  rule.spotId = spotId;
  rule.sceneVersionId = activeScene.value?.id ?? '';
  rule.eventKey = '';
}
async function loadCoupons(programId?: string) {
  try {
    coupons.value = await getRewardAdminCoupons(programId || undefined);
  } catch (cause) {
    message.error(cause instanceof Error ? cause.message : '发放记录加载失败');
  }
}
function revoke(id: string) {
  const reason = window.prompt('请输入撤回原因（至少 2 个字符）');
  if (!reason?.trim()) return;
  void run(() => postRewardAdmin(`coupons/${id}/revoke`, { reason }), '未核销卡券已撤回').then(() => loadCoupons());
}
function copyInvite() {
  void navigator.clipboard.writeText(latestInvite.value).then(() => message.success('邀请令牌已复制'));
}
function assignmentStoreNames(staffId: string): string {
  return data.value.assignments
    .filter((entry: any) => entry.staffId === staffId && entry.active)
    .flatMap((entry: any) => entry.storeIds.map((id: string) => data.value.stores.find((storeItem: any) => storeItem.id === id)?.name || id))
    .join('、');
}

onMounted(() => void reload());
</script>

<template>
  <div class="reward-admin">
    <header class="reward-admin__header">
      <div>
        <h1>景区卡券与事件</h1>
        <p>平台统一配置。发券只由事件命中产生；已领取权益不会随新版配置改变。</p>
      </div>
      <button class="btn ghost" :disabled="loading" @click="reload">刷新</button>
    </header>
    <div v-if="error" class="notice error">{{ error }}</div>
    <nav class="tabs">
      <button :class="{ active: section === 'config' }" @click="section = 'config'">基础与发券规则</button>
      <button :class="{ active: section === 'publish' }" @click="section = 'publish'">场景发布</button>
      <button :class="{ active: section === 'staff' }" @click="section = 'staff'">员工与门店</button>
      <button :class="{ active: section === 'coupons' }" @click="section = 'coupons'; loadCoupons()">卡券台账</button>
    </nav>
    <div v-if="loading" class="loading">正在加载运营数据…</div>
    <template v-else-if="section === 'config'">
      <section class="grid three">
        <form class="card" @submit.prevent="createOrganization">
          <h2>新建运营主体</h2>
          <label>名称<input v-model="organization.name" required placeholder="例如：云山景区" /></label>
          <label>唯一编码<input v-model="organization.code" required placeholder="yunshan" /></label>
          <button class="btn" :disabled="busy">创建主体</button>
        </form>
        <form class="card" @submit.prevent="createStore">
          <h2>新建核销门店</h2>
          <label>运营主体<select v-model="store.organizationId" required><option value="" disabled>请选择</option><option v-for="item in data.organizations" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <label>门店名称<input v-model="store.name" required placeholder="南门游客中心" /></label>
          <button class="btn" :disabled="busy || !store.organizationId">创建门店</button>
        </form>
        <form class="card" @submit.prevent="createSpot">
          <h2>新建景点</h2>
          <label>运营主体<select v-model="spot.organizationId" required><option value="" disabled>请选择</option><option v-for="item in data.organizations" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <label>景点名称<input v-model="spot.name" required placeholder="主峰景区" /></label>
          <button class="btn" :disabled="busy || !spot.organizationId">创建景点</button>
        </form>
      </section>
      <section class="grid two">
        <form class="card" @submit.prevent="createDefinition">
          <h2>{{ definition.familyId ? '创建券种新版本' : '新建券种版本' }}</h2>
          <label>运营主体<select v-model="definition.organizationId" required><option value="" disabled>请选择</option><option v-for="item in data.organizations" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <label>券名称<input v-model="definition.title" required placeholder="山顶纪念饮品券" /></label>
          <label>权益说明<textarea v-model="definition.description" required placeholder="凭券可兑换……" /></label>
          <label>使用条件<textarea v-model="definition.conditions" placeholder="仅限指定门店，不可兑换现金……" /></label>
          <button class="btn" :disabled="busy || !definition.organizationId">保存为新版本</button>
        </form>
        <form class="card" @submit.prevent="createProgram">
          <h2>新建发放方案</h2>
          <label>券定义版本<select v-model="program.couponDefinitionId" required><option value="" disabled>请选择</option><option v-for="item in data.couponDefinitions" :key="item.id" :value="item.id">{{ item.title }} · v{{ item.version }}</option></select></label>
          <label>方案名称<input v-model="program.name" required placeholder="全部打卡礼" /></label>
          <div class="row"><label>活动库存<input v-model.number="program.stockLimit" type="number" min="1" /></label><label>每人限领<input v-model.number="program.perUserLimit" type="number" min="1" /></label></div>
          <label>适用门店<select v-model="program.storeIds" multiple required><option v-for="item in data.stores" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <div class="row"><label>有效期方式<select v-model="program.validityKind"><option value="relative">领取后有效</option><option value="fixed">固定起止时间</option></select></label><label v-if="program.validityKind === 'relative'">有效天数<input v-model.number="program.days" type="number" min="1" /></label><label v-else>开始时间<input v-model="program.startsAt" type="datetime-local" required /></label><label v-if="program.validityKind === 'fixed'">截止时间<input v-model="program.endsAt" type="datetime-local" required /></label></div>
          <button class="btn" :disabled="busy">创建方案草稿</button>
        </form>
      </section>
      <section class="card"><h2>券种版本</h2><table><thead><tr><th>券种</th><th>版本</th><th>说明</th><th></th></tr></thead><tbody><tr v-for="item in data.couponDefinitions" :key="item.id"><td>{{ item.title }}</td><td>v{{ item.version }}</td><td>{{ item.description }}</td><td><button class="btn small" @click="versionDefinition(item)">基于此版本改版</button></td></tr></tbody></table></section>
      <section class="card">
        <h2>发放方案</h2>
        <table><thead><tr><th>方案</th><th>库存 / 已发</th><th>每人上限</th><th>状态</th><th></th></tr></thead><tbody>
          <tr v-for="item in data.programs" :key="item.id"><td>{{ item.name }}</td><td>{{ item.grantedCount }} / {{ item.stockLimit }}</td><td>{{ item.perUserLimit }}</td><td>{{ item.status }}</td><td><button class="btn small" @click="activateProgram(item.id, item.status === 'active' ? 'paused' : 'active')">{{ item.status === 'active' ? '暂停' : '启用' }}</button></td></tr>
        </tbody></table>
      </section>
      <form class="card" @submit.prevent="saveSpotPool">
        <h2>景点可选券池</h2>
        <p class="hint">这里只限制景点可展示和选择的券，不会因进入景点自动发券。</p>
        <div class="grid two">
          <label>景点<select :value="pool.spotId" required @change="selectPoolSpot(($event.target as HTMLSelectElement).value)"><option value="" disabled>请选择</option><option v-for="item in data.spots" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <label>可选券<select v-model="pool.programIds" multiple><option v-for="item in data.programs" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
        </div>
        <button class="btn" :disabled="busy || !pool.spotId">保存券池</button>
      </form>
      <form class="card" @submit.prevent="createRule">
        <h2>事件发券规则</h2>
        <p class="hint">规则只影响到达 server 时处于生效区间的事件。发布新版本后，旧事件不会补发。</p>
        <div class="grid four">
          <label>景点<select :value="rule.spotId" @change="selectTrainScene(($event.target as HTMLSelectElement).value)" required><option value="" disabled>请选择</option><option v-for="item in data.spots" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <label>当前场景版本<select v-model="rule.sceneVersionId"><option v-if="activeScene" :value="activeScene.id">v{{ activeScene.version }}</option></select></label>
          <label>事件<select v-model="rule.eventKey" required><option value="" disabled>请选择</option><option v-for="item in ruleEvents" :key="item.key" :value="item.key">{{ item.name }}（{{ item.key }}）</option></select></label>
          <label>发放方案<select v-model="rule.programId" required><option value="" disabled>请选择</option><option v-for="item in programsForOrganization" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <label>每次发几张<input v-model.number="rule.quantity" type="number" min="1" max="100" /></label>
          <label>开始<input v-model="rule.startsAt" type="datetime-local" required /></label>
          <label>结束<input v-model="rule.endsAt" type="datetime-local" required /></label>
        </div>
        <button class="btn" :disabled="busy">保存规则草稿</button>
      </form>
      <section class="card"><h2>规则版本</h2><table><thead><tr><th>景点 / 事件</th><th>方案</th><th>版本</th><th>生效区间</th><th>状态</th><th></th></tr></thead><tbody>
        <tr v-for="item in data.rules" :key="item.id"><td>{{ item.eventName }}</td><td>{{ data.programs.find(p => p.id === item.programId)?.name || item.programId }}</td><td>v{{ item.version }}</td><td>{{ new Date(item.startsAt).toLocaleString() }} — {{ new Date(item.endsAt).toLocaleString() }}</td><td>{{ item.status }}</td><td><button class="btn small" @click="setRuleStatus(item.id, item.status === 'active' ? 'paused' : 'active')">{{ item.status === 'active' ? '暂停' : '启用' }}</button></td></tr>
      </tbody></table></section>
    </template>
    <template v-else-if="section === 'publish'">
      <form class="card" @submit.prevent="publishScene">
        <h2>发布场景事实版本</h2>
        <p class="hint">这里是 server 的唯一场景事实来源。未配置事件脚本的已发布场景不会产生奖励；发布新打卡集合会触发一次后台完成结算。</p>
        <label>景点<select v-model="publication.spotId" required><option value="" disabled>请选择</option><option v-for="item in data.spots" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
        <label>打卡点节点 ID（逗号分隔）<textarea v-model="publication.pointIds" placeholder="node-a, node-b" /></label>
        <label>Coupon 事件名称（每行一个；系统会自动建立稳定事件键）<textarea v-model="publication.eventNames" placeholder="抵达观景台&#10;找到隐藏石碑" /></label>
        <button class="btn" :disabled="busy || !publication.spotId">发布为新版本</button>
      </form>
      <section class="card"><h2>发布历史</h2><table><thead><tr><th>景点</th><th>版本</th><th>打卡点数</th><th>事件数</th><th>激活 / 结算</th></tr></thead><tbody>
        <tr v-for="item in data.scenes" :key="item.id"><td>{{ data.spots.find(s => s.id === item.spotId)?.name }}</td><td>v{{ item.version }} · {{ item.status }}</td><td>{{ item.checkinPointIds.length }}</td><td>{{ item.namedEvents.length }}</td><td>{{ new Date(item.activatedAt).toLocaleString() }} · {{ item.settlementStatus }} <button v-if="item.settlementStatus === 'failed'" class="btn small" @click="retrySettlement(item.id)">重试</button></td></tr>
      </tbody></table></section>
    </template>
    <template v-else-if="section === 'staff'">
      <section class="grid two">
        <form class="card" @submit.prevent="createStaff"><h2>创建员工邀请</h2><label>员工姓名<input v-model="staff.name" required /></label><button class="btn" :disabled="busy">生成 24 小时邀请</button><div v-if="latestInvite" class="invite"><strong>一次性邀请令牌</strong><code>{{ latestInvite }}</code><button type="button" class="btn small" @click="copyInvite">复制</button></div></form>
        <form class="card" @submit.prevent="saveAssignment"><h2>分配核销门店</h2><label>员工<select v-model="assignment.staffId" required><option value="" disabled>请选择</option><option v-for="item in data.staff" :key="item.id" :value="item.id">{{ item.name }} · {{ item.status }}</option></select></label><label>运营主体<select v-model="assignment.organizationId" required><option value="" disabled>请选择</option><option v-for="item in data.organizations" :key="item.id" :value="item.id">{{ item.name }}</option></select></label><label>授权门店<select v-model="assignment.storeIds" multiple required><option v-for="item in data.stores.filter(s => s.organizationId === assignment.organizationId)" :key="item.id" :value="item.id">{{ item.name }}</option></select></label><button class="btn" :disabled="busy">保存授权</button></form>
      </section>
      <section class="card"><h2>员工</h2><table><thead><tr><th>姓名</th><th>状态</th><th>绑定用户</th><th>门店授权</th></tr></thead><tbody><tr v-for="item in data.staff" :key="item.id"><td>{{ item.name }}</td><td>{{ item.status }}</td><td>{{ item.boundUserId || '待绑定' }}</td><td>{{ assignmentStoreNames(item.id) }}</td></tr></tbody></table></section>
    </template>
    <template v-else>
      <section class="card"><div class="section-title"><h2>发放与核销台账</h2><button class="btn small" @click="loadCoupons()">刷新</button></div><table><thead><tr><th>券种快照</th><th>状态</th><th>领取</th><th>到期</th><th></th></tr></thead><tbody>
        <tr v-for="item in coupons" :key="item.id"><td>{{ item.snapshot?.title }}</td><td>{{ item.status }}</td><td>{{ new Date(item.grantedAt).toLocaleString() }}</td><td>{{ new Date(item.expiresAt).toLocaleString() }}</td><td><button v-if="item.status === 'unused'" class="btn small danger" @click="revoke(item.id)">撤回</button></td></tr>
      </tbody></table></section>
    </template>
  </div>
</template>

<style scoped>
.reward-admin { padding: 24px; color: #1f2937; }
.reward-admin__header,.section-title { display:flex; align-items:center; justify-content:space-between; gap:16px; }
h1,h2,p { margin-top:0; } h1 { margin-bottom:6px; } h2 { margin-bottom:14px; font-size:17px; }
.tabs { display:flex; gap:8px; margin:20px 0; border-bottom:1px solid #e5e7eb; }
.tabs button { padding:10px 16px; border:0; background:transparent; cursor:pointer; }
.tabs button.active { color:#b45309; border-bottom:2px solid #b45309; font-weight:700; }
.grid { display:grid; gap:16px; margin-bottom:16px; } .grid.two { grid-template-columns:repeat(2,minmax(0,1fr)); } .grid.three { grid-template-columns:repeat(3,minmax(0,1fr)); } .grid.four { grid-template-columns:repeat(4,minmax(0,1fr)); }
.card { margin-bottom:16px; padding:18px; border:1px solid #e7e5e4; border-radius:12px; background:white; }
label { display:flex; flex-direction:column; gap:6px; margin-bottom:12px; color:#57534e; font-size:13px; }
input,select,textarea { box-sizing:border-box; width:100%; padding:8px 10px; border:1px solid #d6d3d1; border-radius:7px; background:white; } textarea { min-height:72px; resize:vertical; } select[multiple] { min-height:96px; }
.row { display:grid; grid-template-columns:1fr 1fr; gap:12px; } .hint { color:#78716c; line-height:1.6; }
.btn { width:max-content; padding:8px 14px; border:0; border-radius:7px; background:#1f2937; color:white; cursor:pointer; } .btn:disabled { opacity:.5; cursor:not-allowed; } .btn.ghost { border:1px solid #d6d3d1; background:white; color:#292524; } .btn.small { padding:5px 9px; font-size:12px; } .btn.danger { background:#b91c1c; }
table { width:100%; border-collapse:collapse; font-size:13px; } th,td { padding:9px 8px; border-bottom:1px solid #f0efed; text-align:left; vertical-align:top; }
.notice { margin:12px 0; padding:10px 12px; border-radius:8px; } .notice.error { background:#fef2f2; color:#991b1b; }
.loading { padding:60px; text-align:center; color:#78716c; } .invite { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-top:12px; padding:12px; border-radius:8px; background:#fffbeb; } .invite code { width:100%; word-break:break-all; }
@media(max-width:1000px){.grid.two,.grid.three,.grid.four{grid-template-columns:1fr}}
</style>
