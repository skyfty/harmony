<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { message } from 'ant-design-vue';
import {
  createCoupon, createCouponType, deleteCoupon, deleteCouponType,
  listCoupons, listCouponTypes, listIssuedCoupons, updateCoupon, updateCouponType,
  type CouponItem, type CouponTypeItem, type IssuedCouponItem,
} from '#/api/core/spotCoupons';

const activeTab = ref<'coupons' | 'types' | 'issued'>('coupons');
const loading = ref(true);
const types = ref<CouponTypeItem[]>([]);
const coupons = ref<CouponItem[]>([]);
const issued = ref<IssuedCouponItem[]>([]);
const editingCouponId = ref('');
const editingTypeId = ref('');
const couponForm = reactive({
  typeId: '', title: '', description: '', validUntil: '', stockLimit: 100,
  isVisible: true, productId: '', usageRules: '',
});
const typeForm = reactive({ name: '', code: '', iconUrl: '', sort: 0, enabled: true });

const typeName = (id: string) => types.value.find((item) => item.id === id)?.name || '—';

async function reload() {
  loading.value = true;
  try {
    [types.value, coupons.value, issued.value] = await Promise.all([
      listCouponTypes(), listCoupons({ includeDeleted: true }), listIssuedCoupons(),
    ]);
  } catch (error) {
    message.error(error instanceof Error ? error.message : '卡券数据加载失败');
  } finally {
    loading.value = false;
  }
}

function resetCouponForm() {
  editingCouponId.value = '';
  Object.assign(couponForm, {
    typeId: types.value.find((item) => item.enabled)?.id || '',
    title: '', description: '',
    validUntil: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 16),
    stockLimit: 100, isVisible: true, productId: '', usageRules: '',
  });
}

function editCoupon(item: CouponItem) {
  editingCouponId.value = item.id;
  Object.assign(couponForm, {
    typeId: item.typeId,
    title: item.title,
    description: item.description,
    validUntil: new Date(item.validUntil).toISOString().slice(0, 16),
    stockLimit: item.stockLimit,
    isVisible: item.isVisible,
    productId: item.productId || '',
    usageRules: item.usageRules ? JSON.stringify(item.usageRules, null, 2) : '',
  });
}

async function submitCoupon() {
  let usageRules: Record<string, unknown> | null = null;
  if (couponForm.usageRules.trim()) {
    try {
      usageRules = JSON.parse(couponForm.usageRules);
    } catch {
      message.error('使用规则不是有效的 JSON');
      return;
    }
  }
  const body = {
    typeId: couponForm.typeId,
    title: couponForm.title,
    description: couponForm.description,
    validUntil: new Date(couponForm.validUntil).toISOString(),
    stockLimit: Number(couponForm.stockLimit),
    isVisible: couponForm.isVisible,
    productId: couponForm.productId.trim() || null,
    usageRules,
  };
  try {
    if (editingCouponId.value) await updateCoupon(editingCouponId.value, body);
    else await createCoupon(body);
    message.success(editingCouponId.value ? '卡券已修改，已发放的券面保持不变' : '卡券已创建');
    resetCouponForm();
    await reload();
  } catch (error) {
    message.error(error instanceof Error ? error.message : '保存失败');
  }
}

async function removeCoupon(item: CouponItem) {
  try {
    await deleteCoupon(item.id);
    message.success(item.grantedCount ? '已停止发放并解除景点配置，已发放卡券仍可核销' : '卡券已删除');
    await reload();
  } catch (error) {
    message.error(error instanceof Error ? error.message : '删除失败');
  }
}

function resetTypeForm() {
  editingTypeId.value = '';
  Object.assign(typeForm, { name: '', code: '', iconUrl: '', sort: types.value.length, enabled: true });
}
function editType(item: CouponTypeItem) {
  editingTypeId.value = item.id;
  Object.assign(typeForm, { ...item });
}
async function submitType() {
  try {
    if (editingTypeId.value) await updateCouponType(editingTypeId.value, typeForm);
    else await createCouponType(typeForm);
    message.success(editingTypeId.value ? '类型已修改' : '类型已创建');
    resetTypeForm();
    await reload();
  } catch (error) {
    message.error(error instanceof Error ? error.message : '类型保存失败');
  }
}
async function removeType(item: CouponTypeItem) {
  try {
    await deleteCouponType(item.id);
    message.success('类型已删除');
    await reload();
  } catch (error) {
    message.error(error instanceof Error ? error.message : '类型删除失败');
  }
}

function date(value: string) {
  return new Date(value).toLocaleString('zh-CN');
}

onMounted(async () => {
  await reload();
  resetCouponForm();
  resetTypeForm();
});
</script>

<template>
  <div class="coupon-admin">
    <header>
      <div><h1>卡券管理</h1><p>卡券只由景点“进入即送”或事件规则发放；每名玩家每券最多获得一次。</p></div>
      <button class="btn ghost" @click="reload">刷新</button>
    </header>
    <nav>
      <button :class="{ active: activeTab === 'coupons' }" @click="activeTab = 'coupons'">卡券列表</button>
      <button :class="{ active: activeTab === 'types' }" @click="activeTab = 'types'">卡券类型</button>
      <button :class="{ active: activeTab === 'issued' }" @click="activeTab = 'issued'">玩家卡券</button>
    </nav>
    <div v-if="loading" class="state">正在加载…</div>
    <template v-else-if="activeTab === 'coupons'">
      <form class="card form-grid" @submit.prevent="submitCoupon">
        <h2 class="full">{{ editingCouponId ? '修改卡券' : '新建卡券' }}</h2>
        <label>卡券类型<select v-model="couponForm.typeId" required><option v-for="item in types.filter(t => t.enabled)" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
        <label>标题<input v-model="couponForm.title" required maxlength="120" /></label>
        <label class="wide">说明<textarea v-model="couponForm.description" required /></label>
        <label>有效期至<input v-model="couponForm.validUntil" type="datetime-local" required /></label>
        <label>总库存<input v-model.number="couponForm.stockLimit" type="number" min="1" required /><small v-if="editingCouponId">不能低于已发数量</small></label>
        <label>关联商品 ID（仅展示，不自动发券）<input v-model="couponForm.productId" placeholder="可选" /></label>
        <label>使用规则 JSON<textarea v-model="couponForm.usageRules" placeholder='例如 {"每人限用":1}' /></label>
        <label class="check"><input v-model="couponForm.isVisible" type="checkbox" />在卡券列表中可见</label>
        <div class="actions full"><button class="btn" type="submit">{{ editingCouponId ? '保存修改' : '创建卡券' }}</button><button v-if="editingCouponId" class="btn ghost" type="button" @click="resetCouponForm">取消</button></div>
      </form>
      <section class="card"><h2>系统卡券</h2><table><thead><tr><th>标题</th><th>类型</th><th>有效期</th><th>库存 / 已发</th><th>状态</th><th></th></tr></thead><tbody>
        <tr v-for="item in coupons" :key="item.id" :class="{ deleted: item.deletedAt }"><td>{{ item.title }}</td><td>{{ item.type?.name || typeName(item.typeId) }}</td><td>{{ date(item.validUntil) }}</td><td>{{ item.grantedCount }} / {{ item.stockLimit }}</td><td>{{ item.deletedAt ? '已删除（保留持券人）' : item.isVisible ? '可见' : '隐藏' }}</td><td><button v-if="!item.deletedAt" class="btn small" @click="editCoupon(item)">修改</button> <button v-if="!item.deletedAt" class="btn small danger" @click="removeCoupon(item)">删除</button></td></tr>
      </tbody></table></section>
    </template>
    <template v-else-if="activeTab === 'types'">
      <form class="card form-grid" @submit.prevent="submitType">
        <h2 class="full">{{ editingTypeId ? '修改卡券类型' : '新建卡券类型' }}</h2>
        <label>名称<input v-model="typeForm.name" required /></label><label>编码<input v-model="typeForm.code" required /></label>
        <label>图标 URL<input v-model="typeForm.iconUrl" /></label><label>排序<input v-model.number="typeForm.sort" type="number" /></label>
        <label class="check"><input v-model="typeForm.enabled" type="checkbox" />启用</label>
        <div class="actions full"><button class="btn">保存</button><button v-if="editingTypeId" type="button" class="btn ghost" @click="resetTypeForm">取消</button></div>
      </form>
      <section class="card"><table><thead><tr><th>名称</th><th>编码</th><th>排序</th><th>状态</th><th></th></tr></thead><tbody><tr v-for="item in types" :key="item.id"><td>{{ item.name }}</td><td>{{ item.code }}</td><td>{{ item.sort }}</td><td>{{ item.enabled ? '启用' : '停用' }}</td><td><button class="btn small" @click="editType(item)">修改</button> <button class="btn small danger" @click="removeType(item)">删除</button></td></tr></tbody></table></section>
    </template>
    <section v-else class="card"><h2>玩家已获得的卡券</h2><table><thead><tr><th>券面快照</th><th>玩家</th><th>状态</th><th>领取</th><th>到期 / 核销</th><th>核销人</th></tr></thead><tbody>
      <tr v-for="item in issued" :key="item.id"><td>{{ item.snapshot.title }}<small>{{ item.snapshot.typeName }}</small></td><td>{{ item.userId }}</td><td>{{ item.status }}</td><td>{{ date(item.claimedAt) }}</td><td>{{ item.status === 'used' ? date(item.usedAt || item.expiresAt) : date(item.expiresAt) }}</td><td>{{ item.redeemerUserId || '—' }}</td></tr>
    </tbody></table></section>
  </div>
</template>

<style scoped>
.coupon-admin{padding:24px;color:#1f2937}header{display:flex;justify-content:space-between;gap:16px}h1,h2,p{margin-top:0}h2{font-size:17px}nav{display:flex;gap:8px;margin:20px 0;border-bottom:1px solid #e5e7eb}nav button{padding:10px 16px;border:0;background:transparent;cursor:pointer}nav button.active{color:#b45309;border-bottom:2px solid #b45309;font-weight:700}.card{margin-bottom:16px;padding:18px;border:1px solid #e7e5e4;border-radius:12px;background:white}.form-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.full{grid-column:1/-1}.wide{grid-column:1/-1}label{display:flex;flex-direction:column;gap:5px;color:#57534e;font-size:13px}label.check{flex-direction:row;align-items:center}input,select,textarea{box-sizing:border-box;width:100%;padding:8px 10px;border:1px solid #d6d3d1;border-radius:7px;background:white}label.check input{width:auto}textarea{min-height:70px}.btn{padding:8px 13px;border:0;border-radius:7px;background:#1f2937;color:white;cursor:pointer}.btn.small{padding:4px 8px;font-size:12px}.btn.danger{background:#b91c1c}.btn.ghost{border:1px solid #d6d3d1;background:white;color:#292524}.actions{display:flex;gap:8px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:9px 7px;border-bottom:1px solid #f0efed;text-align:left}td small{display:block;color:#78716c}.deleted{opacity:.55}.state{padding:50px;text-align:center}@media(max-width:900px){.form-grid{grid-template-columns:1fr}}
</style>
