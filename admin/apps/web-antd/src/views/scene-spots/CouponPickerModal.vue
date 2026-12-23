<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Button, Checkbox, Empty, Input, message, Modal, Pagination, Select, Spin, Tag } from 'ant-design-vue';
import {
  listCouponOptions, listCouponTypes,
  type CouponSelectionItem, type CouponTypeItem,
} from '#/api/core/spotCoupons';
import CouponFormModal from '../coupons/components/CouponFormModal.vue';

const props = defineProps<{
  open: boolean;
  spotId: string;
  spotName: string;
  selectedIds: string[];
  targetLabel: string;
}>();
const emit = defineEmits<{
  (event: 'update:open', value: boolean): void;
  (event: 'confirm', value: { ids: string[]; items: CouponSelectionItem[] }): void;
}>();

const loading = ref(false);
const keyword = ref('');
const typeId = ref<string | undefined>();
const typeOptions = ref<Array<{ label: string; value: string }>>([]);
const page = ref(1);
const pageSize = ref(10);
const total = ref(0);
const items = ref<CouponSelectionItem[]>([]);
const workingIds = ref<string[]>([]);
const knownItems = ref<Record<string, CouponSelectionItem>>({});
const createOpen = ref(false);
let loadToken = 0;

const selectedItems = computed(() =>
  workingIds.value
    .map((id) => knownItems.value[id])
    .filter((item): item is CouponSelectionItem => Boolean(item)),
);
const visibleSelectedCount = computed(() => workingIds.value.length);

function remember(rows: CouponSelectionItem[]) {
  const next = { ...knownItems.value };
  for (const row of rows) next[row.id] = row;
  knownItems.value = next;
}

async function loadPage() {
  const token = ++loadToken;
  loading.value = true;
  try {
    const result = await listCouponOptions({
      page: page.value,
      pageSize: pageSize.value,
      keyword: keyword.value.trim() || undefined,
      typeId: typeId.value || undefined,
      spotId: props.spotId,
    });
    if (token !== loadToken) return;
    items.value = result.items;
    total.value = result.total;
    remember(result.items);
  } catch (error) {
    if (token === loadToken) message.error(error instanceof Error ? error.message : '卡券加载失败');
  } finally {
    if (token === loadToken) loading.value = false;
  }
}

async function initialize() {
  workingIds.value = [...new Set(props.selectedIds)];
  keyword.value = '';
  typeId.value = undefined;
  page.value = 1;
  try {
    const [types, resolved] = await Promise.all([
      listCouponTypes(),
      workingIds.value.length
        ? listCouponOptions({ ids: workingIds.value.join(','), spotId: props.spotId })
        : Promise.resolve({ items: [] as CouponSelectionItem[], total: 0, page: 1, pageSize: 0 }),
    ]);
    typeOptions.value = (types as CouponTypeItem[]).map((item) => ({ label: item.name, value: item.id }));
    remember(resolved.items);
  } catch {
    typeOptions.value = [];
  }
  await loadPage();
}

function isSelected(id: string) {
  return workingIds.value.includes(id);
}

function toggle(item: CouponSelectionItem) {
  if (isSelected(item.id)) {
    workingIds.value = workingIds.value.filter((id) => id !== item.id);
    return;
  }
  if (!item.selectable) return;
  workingIds.value = [...workingIds.value, item.id];
  remember([item]);
}

function remove(id: string) {
  workingIds.value = workingIds.value.filter((item) => item !== id);
}

function search() {
  page.value = 1;
  void loadPage();
}

function resetFilters() {
  keyword.value = '';
  typeId.value = undefined;
  page.value = 1;
  void loadPage();
}

function changePage(nextPage: number, nextSize: number) {
  page.value = nextPage;
  pageSize.value = nextSize;
  void loadPage();
}

function confirm() {
  emit('confirm', {
    ids: [...workingIds.value],
    items: selectedItems.value,
  });
  emit('update:open', false);
}

function statusLabel(item: CouponSelectionItem) {
  if (item.status === 'expired') return '已过期';
  if (item.status === 'sold-out') return '已领完，补库存后生效';
  return '可选择';
}

async function handleCreated(coupon: { id: string }) {
  createOpen.value = false;
  try {
    const resolved = await listCouponOptions({ ids: coupon.id, spotId: props.spotId });
    const created = resolved.items[0];
    if (!created) {
      message.warning('卡券已创建，但暂未能加入当前选择');
      await loadPage();
      return;
    }
    remember([created]);
    if (created.selectable && !workingIds.value.includes(created.id)) {
      workingIds.value = [...workingIds.value, created.id];
    }
    if (!created.selectable) {
      message.warning('卡券已创建，但当前已过期，暂不能选择；请修改有效期后再选');
    }
    await loadPage();
  } catch (error) {
    message.error(error instanceof Error ? error.message : '新卡券加载失败');
  }
}

watch(() => props.open, (open) => {
  if (open) void initialize();
  else createOpen.value = false;
});
</script>

<template>
  <Modal
    :open="open"
    :width="860"
    :title="`选择卡券 · ${targetLabel}`"
    :mask-closable="false"
    destroy-on-close
    @cancel="emit('update:open', false)"
  >
    <div class="coupon-picker">
      <div class="coupon-picker__filters">
        <Input
          v-model:value="keyword"
          allow-clear
          placeholder="搜索卡券标题或说明"
          @press-enter="search"
          @change="!keyword && search()"
        />
        <Select
          v-model:value="typeId"
          allow-clear
          placeholder="全部卡券类型"
          :options="typeOptions"
          @change="search"
        />
        <Button type="primary" @click="search">查询</Button>
        <Button @click="resetFilters">重置</Button>
      </div>

      <div class="coupon-picker__selection">
        <div class="coupon-picker__selection-head">
          <strong>已选择 {{ visibleSelectedCount }} 张</strong>
        </div>
        <div v-if="selectedItems.length" class="coupon-picker__selected-tags">
          <Tag
            v-for="item in selectedItems"
            :key="item.id"
            closable
            color="blue"
            @close.prevent="remove(item.id)"
          >
            {{ item.title }}
          </Tag>
        </div>
        <span v-else class="coupon-picker__empty-selection">尚未选择卡券</span>
      </div>

      <div class="coupon-picker__result-head">
        <span>共 {{ total }} 张卡券</span>
        <Button v-access:code="'coupon:write'" type="primary" ghost @click="createOpen = true">
          新建卡券
        </Button>
      </div>
      <Spin :spinning="loading">
        <div class="coupon-picker__list">
          <label
            v-for="item in items"
            :key="item.id"
            class="coupon-option"
            :class="{
              'coupon-option--selected': isSelected(item.id),
              'coupon-option--disabled': !item.selectable && !isSelected(item.id),
            }"
          >
            <Checkbox
              :checked="isSelected(item.id)"
              :disabled="!item.selectable && !isSelected(item.id)"
              @change="toggle(item)"
            />
            <div class="coupon-option__main">
              <div class="coupon-option__title">
                <strong>{{ item.title }}</strong>
                <Tag color="blue">{{ item.typeName || '未分类' }}</Tag>
                <Tag v-if="!item.spotId" color="green">公共</Tag>
                <Tag v-else color="purple">本景点专有</Tag>
                <Tag :color="item.status === 'available' ? 'green' : item.status === 'sold-out' ? 'orange' : 'default'">
                  {{ statusLabel(item) }}
                </Tag>
              </div>
              <div class="coupon-option__description">{{ item.description || '暂无说明' }}</div>
            </div>
            <div class="coupon-option__facts">
              <span>有效期至 {{ new Date(item.validUntil).toLocaleDateString('zh-CN') }}</span>
              <span>剩余 {{ item.remaining }} / {{ item.stockLimit }}</span>
            </div>
          </label>
          <Empty v-if="!loading && !items.length" description="没有符合条件的卡券" />
        </div>
      </Spin>
      <div class="coupon-picker__pager">
        <Pagination
          :current="page"
          :page-size="pageSize"
          :total="total"
          :page-size-options="['10', '20', '50']"
          show-size-changer
          :show-total="(value: number) => `共 ${value} 张`"
          @change="changePage"
          @showSizeChange="changePage"
        />
      </div>
    </div>

    <template #footer>
      <div class="coupon-picker__footer">
        <div>
          <Button @click="emit('update:open', false)">取消</Button>
          <Button type="primary" @click="confirm">确认选择（{{ visibleSelectedCount }}）</Button>
        </div>
      </div>
    </template>
  </Modal>

  <CouponFormModal
    v-model:open="createOpen"
    :fixed-spot="{ id: spotId, title: spotName }"
    @saved="handleCreated"
  />
</template>

<style scoped>
.coupon-picker__filters{display:grid;grid-template-columns:minmax(220px,1fr) 190px auto auto;gap:8px;margin-bottom:14px}.coupon-picker__selection{padding:11px 12px;border:1px solid #e5e7eb;border-radius:9px;background:#fafafa}.coupon-picker__selection-head{display:flex;justify-content:space-between;gap:12px;font-size:13px}.coupon-picker__empty-selection{color:#8c8c8c;font-size:12px}.coupon-picker__selected-tags{display:flex;flex-wrap:wrap;gap:5px;max-height:94px;margin-top:9px;overflow:auto}.coupon-picker__empty-selection{display:block;margin-top:8px}.coupon-picker__result-head{display:flex;justify-content:space-between;margin:14px 2px 7px;color:#78716c;font-size:12px}.coupon-picker__list{min-height:260px;max-height:390px;overflow:auto;border:1px solid #eee;border-radius:9px}.coupon-option{display:flex;align-items:center;gap:11px;padding:11px 12px;border-bottom:1px solid #f0f0f0;cursor:pointer}.coupon-option:last-child{border-bottom:0}.coupon-option:hover{background:#fafafa}.coupon-option--selected{background:#eef5ff}.coupon-option--disabled{cursor:not-allowed;background:#fafafa;opacity:.58}.coupon-option__main{min-width:0;flex:1}.coupon-option__title{display:flex;align-items:center;gap:6px}.coupon-option__description{margin-top:4px;color:#6b7280;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.coupon-option__facts{display:flex;flex:none;flex-direction:column;align-items:flex-end;gap:4px;color:#78716c;font-size:12px}.coupon-picker__pager{display:flex;justify-content:flex-end;margin-top:12px}.coupon-picker__footer{display:flex;align-items:center;justify-content:flex-end;gap:16px}.coupon-picker__footer>div{display:flex;flex:none;gap:8px}@media(max-width:720px){.coupon-picker__filters{grid-template-columns:1fr}.coupon-option__facts{display:none}}
</style>
