<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { GripVertical, Pencil, Plus, Search, Trash2 } from 'lucide-vue-next'
import { useAppInfo } from '@/store/app'
import { Time } from '@/utils/timerEvent'
import AppSelect from '@/components/AppSelect.vue'
import NoData from '@/components/NoData.vue'
import PageHeading from '@/components/layout/PageHeading.vue'
import { Button } from '@/components/ui/button'

interface Category {
  id: number
  name: string
}
type Scope = number | 'assigned'

const store = useAppInfo()
const categories = ref<Category[]>([])
const classifiedOptions = computed(() => categories.value.map(c => ({ value: String(c.id), label: c.name })))
const categoryOptions = computed(() => [{ value: '0', label: '未分类' }, ...classifiedOptions.value])
const name = ref('')
const editing = ref<number | null>(null)
const nameInput = ref<HTMLInputElement>()
const error = ref('')
const message = ref('')
const busy = ref(false)
const ready = ref(false)
const scope = ref<Scope>(0)
const query = ref('')
const searchInput = ref<HTMLInputElement>()
const appList = ref<HTMLElement>()
const categoryStats = computed(() => {
  const stats = new Map<number, { count: number, time: number }>()
  for (const app of store.appInfoList) {
    const entry = stats.get(app.categoryId) ?? { count: 0, time: 0 }
    entry.count++
    entry.time += app.totalTime
    stats.set(app.categoryId, entry)
  }
  return stats
})
const categoryRows = computed(() => [{ id: 0, name: '未分类' }, ...categories.value].map(category => ({
  ...category,
  count: categoryStats.value.get(category.id)?.count ?? 0,
  time: Time.toString(categoryStats.value.get(category.id)?.time ?? 0),
})))
const pendingCount = computed(() => categoryStats.value.get(0)?.count ?? 0)
const activeCategory = computed(() => categories.value.find(category => category.id === scope.value))
const searchTerm = computed(() => query.value.trim().toLowerCase())
const apps = computed(() => store.appInfoList.filter(app =>
  (scope.value === 'assigned' ? app.categoryId !== 0 : app.categoryId === scope.value)
  && `${app.name} ${app.alias}`.toLowerCase().includes(searchTerm.value),
))
const emptyTitle = computed(() => {
  if (searchTerm.value)
    return '没有匹配的应用'
  if (scope.value === 0)
    return store.appInfoList.length ? '所有应用已归类' : '暂无应用记录'
  return activeCategory.value ? '此分类暂无应用' : '暂无已归类应用'
})
const selectedIds = ref(new Set<number>())
const bulkCategory = ref('')
const bulkOptions = computed(() => categoryOptions.value.filter(option => Number(option.value) !== scope.value))
const dragIds = ref<number[]>([])
const dropTarget = ref<number | null>(null)
const allVisibleSelected = computed(() => apps.value.length > 0 && apps.value.every(app => selectedIds.value.has(app.id!)))

watch([scope, searchTerm], () => {
  if (appList.value)
    appList.value.scrollTop = 0
}, { flush: 'post' })

async function load() {
  categories.value = await window.ipcRenderer.invoke('categories:list')
  const loadedApps = await store.getAppInfo()
  const validIds = new Set(loadedApps.map(app => app.id))
  for (const id of selectedIds.value) {
    if (!validIds.has(id))
      selectedIds.value.delete(id)
  }
  ready.value = true
}
onMounted(() => void action(load))
async function action(fn: () => Promise<unknown>) {
  if (busy.value)
    return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    await fn()
  }
  catch (e) {
    error.value = String(e)
  }
  finally {
    busy.value = false
  }
}
async function save() {
  await action(async () => {
    const wasEditing = editing.value !== null
    await window.ipcRenderer.invoke('categories:save', editing.value, name.value)
    cancelEdit()
    await load()
    message.value = wasEditing ? '分类名称已更新' : '分类已创建'
  })
}
async function remove(c: Category) {
  // eslint-disable-next-line no-alert
  if (!window.confirm(`删除“${c.name}”？其中的应用将变为未分类。`))
    return
  await action(async () => {
    await window.ipcRenderer.invoke('categories:delete', c.id)
    await load()
    if (scope.value === c.id)
      showScope(0)
    if (bulkCategory.value === String(c.id))
      bulkCategory.value = ''
    if (editing.value === c.id)
      cancelEdit()
    message.value = '分类已删除'
  })
}
function showScope(value: Scope) {
  if (scope.value === value)
    return
  scope.value = value
  clearSelection()
}
function clearSelection() {
  selectedIds.value.clear()
  bulkCategory.value = ''
}
function toggleSelected(id: number) {
  if (!selectedIds.value.delete(id))
    selectedIds.value.add(id)
  if (!selectedIds.value.size)
    bulkCategory.value = ''
}
function toggleVisible() {
  const unselect = allVisibleSelected.value
  for (const app of apps.value) {
    if (unselect)
      selectedIds.value.delete(app.id!)
    else
      selectedIds.value.add(app.id!)
  }
  if (!selectedIds.value.size)
    bulkCategory.value = ''
}
async function assignMany(ids: Iterable<number>, categoryId: number) {
  const appIds = [...ids]
  if (!appIds.length || scope.value === categoryId)
    return
  const focusedControl = document.activeElement
  await action(async () => {
    const result = await window.ipcRenderer.invoke('apps:batch-category', appIds, categoryId)
    await load()
    for (const id of appIds)
      selectedIds.value.delete(id)
    if (!selectedIds.value.size)
      bulkCategory.value = ''
    const target = categoryOptions.value.find(option => Number(option.value) === categoryId)?.label
    message.value = `已将 ${result.updated} 个应用归类为${target}`
    await nextTick()
    if (focusedControl !== document.body && !focusedControl?.isConnected && document.activeElement === document.body)
      searchInput.value?.focus()
  })
}
function startDrag(event: DragEvent, id: number) {
  if (busy.value || !event.dataTransfer)
    return
  dragIds.value = selectedIds.value.has(id) ? [...selectedIds.value] : [id]
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', `${dragIds.value.length} 个应用`)
}
function onDragOver(event: DragEvent, categoryId: number) {
  if (!dragIds.value.length || busy.value || scope.value === categoryId)
    return
  event.preventDefault()
  if (event.dataTransfer)
    event.dataTransfer.dropEffect = 'move'
  dropTarget.value = categoryId
}
function drop(event: DragEvent, categoryId: number) {
  event.preventDefault()
  const ids = [...dragIds.value]
  dragIds.value = []
  dropTarget.value = null
  void assignMany(ids, categoryId)
}
function endDrag() {
  dragIds.value = []
  dropTarget.value = null
}
async function editCategory(category: Category) {
  editing.value = category.id
  name.value = category.name
  await nextTick()
  nameInput.value?.focus()
  nameInput.value?.select()
}
function cancelEdit() {
  editing.value = null
  name.value = ''
}
</script>

<template>
  <div>
    <PageHeading title="分类">
      <template #actions>
        <p role="status" class="text-sm text-muted-foreground">
          {{ message }}
        </p>
      </template>
    </PageHeading>
    <p v-if="error" role="alert" class="error-message">
      {{ error }}
    </p>

    <div class="category-layout">
      <section class="surface p-4" aria-labelledby="manage-categories">
        <h2 id="manage-categories" class="section-title">
          管理分类
        </h2>
        <form class="category-form" @submit.prevent="save">
          <input ref="nameInput" v-model="name" maxlength="40" placeholder="分类名称" :aria-label="editing === null ? '分类名称' : '修改分类名称'" :disabled="busy">
          <Button size="sm" class="gap-1" :disabled="busy || !name.trim()">
            <Plus v-if="editing === null" :size="14" aria-hidden="true" />
            {{ editing === null ? '新建' : '保存' }}
          </Button>
          <Button v-if="editing !== null" type="button" size="sm" variant="ghost" :disabled="busy" @click="cancelEdit">
            取消
          </Button>
        </form>
        <ul class="category-list" aria-label="分类列表">
          <li
            v-for="c in categoryRows" :key="c.id"
            class="category-target"
            :class="{ 'drop-target': dropTarget === c.id, 'active-category': scope === c.id }"
            @dragover="onDragOver($event, c.id)" @dragleave="dropTarget = null" @drop="drop($event, c.id)"
          >
            <button
              type="button" class="category-link" :aria-pressed="scope === c.id" :aria-label="`查看${c.name}应用`"
              aria-controls="category-apps" :disabled="busy" :title="c.name" @click="showScope(c.id)"
            >
              <span class="block truncate font-medium">{{ c.name }}</span>
              <span class="block text-xs text-muted-foreground">{{ c.count }} 个应用 · {{ c.time }}</span>
            </button>
            <div class="category-actions">
              <Button v-if="selectedIds.size && scope !== c.id" size="sm" variant="outline" :aria-label="`归入${c.name}`" :disabled="busy" @click="assignMany(selectedIds, c.id)">
                归入
              </Button>
              <Button v-if="c.id" size="icon" variant="ghost" class="size-8" :title="`重命名${c.name}`" :aria-label="`重命名${c.name}`" :disabled="busy" @click="editCategory(c)">
                <Pencil :size="15" aria-hidden="true" />
              </Button>
              <Button v-if="c.id" size="icon" variant="ghost" class="size-8 text-[hsl(var(--danger-text))]" :title="`删除${c.name}`" :aria-label="`删除${c.name}`" :disabled="busy" @click="remove(c)">
                <Trash2 :size="15" aria-hidden="true" />
              </Button>
            </div>
          </li>
        </ul>
      </section>

      <section id="category-apps" class="surface assign-panel p-4" aria-labelledby="assign-apps" :aria-busy="busy">
        <h2 id="assign-apps" class="section-title">
          应用归类
        </h2>
        <div class="scope-picker" role="group" aria-label="应用范围">
          <button type="button" :aria-pressed="scope === 0" :disabled="busy" @click="showScope(0)">
            待归类 <span>{{ pendingCount }}</span>
          </button>
          <button type="button" :aria-pressed="scope !== 0" :disabled="busy" @click="showScope('assigned')">
            已归类 <span>{{ store.appInfoList.length - pendingCount }}</span>
          </button>
        </div>
        <div v-if="activeCategory" class="category-filter">
          <span class="min-w-0 truncate" :title="activeCategory.name">当前分类 · {{ activeCategory.name }}</span>
          <Button variant="ghost" size="sm" class="shrink-0" :disabled="busy" @click="showScope('assigned')">
            查看全部已归类
          </Button>
        </div>

        <div class="list-toolbar">
          <div class="search-field">
            <Search :size="16" aria-hidden="true" />
            <input ref="searchInput" v-model="query" type="search" placeholder="搜索当前列表" aria-label="搜索当前列表">
          </div>
          <Button size="sm" variant="outline" :disabled="busy || !apps.length" @click="toggleVisible">
            {{ allVisibleSelected ? '取消全选' : '全选结果' }}
          </Button>
        </div>
        <div v-if="selectedIds.size" class="batch-toolbar">
          <span class="text-sm font-medium">已选 {{ selectedIds.size }} 个应用</span>
          <div class="flex flex-wrap items-center gap-2">
            <AppSelect v-model="bulkCategory" label="批量目标分类" placeholder="选择目标分类" :options="bulkOptions" :disabled="busy || !bulkOptions.length" class="h-8 w-36" />
            <Button size="sm" :disabled="busy || !bulkCategory" @click="assignMany(selectedIds, Number(bulkCategory))">
              应用分类
            </Button>
            <Button size="sm" variant="ghost" :disabled="busy" @click="clearSelection">
              清空选择
            </Button>
          </div>
        </div>

        <p v-if="ready && !categories.length && apps.length" class="my-3 text-sm text-muted-foreground">
          新建一个分类后，即可归类应用。
        </p>
        <NoData v-if="ready && !apps.length" :title="emptyTitle">
          <Button v-if="searchTerm" size="sm" variant="ghost" @click="query = ''; searchInput?.focus()">
            清除搜索
          </Button>
          <Button v-else-if="scope === 0 && store.appInfoList.length" size="sm" variant="ghost" :disabled="busy" @click="showScope('assigned')">
            查看已归类
          </Button>
        </NoData>
        <ul v-if="apps.length" ref="appList" class="app-list" aria-label="应用列表">
          <li
            v-for="app in apps" :key="app.id"
            class="app-choice" :class="{ 'selected-app': selectedIds.has(app.id!) }"
            :draggable="!busy" @dragstart="startDrag($event, app.id!)" @dragend="endDrag"
          >
            <GripVertical :size="15" class="shrink-0 text-muted-foreground" aria-hidden="true" />
            <label class="app-label" :title="app.alias || app.name">
              <input type="checkbox" class="shrink-0" :checked="selectedIds.has(app.id!)" :aria-label="`选择${app.alias || app.name}`" :disabled="busy" @change="toggleSelected(app.id!)">
              <span class="truncate">{{ app.alias || app.name }}</span>
            </label>
            <AppSelect
              :model-value="app.categoryId ? String(app.categoryId) : ''"
              :label="`${app.name}的分类`" placeholder="选择分类"
              :options="app.categoryId ? categoryOptions : classifiedOptions"
              :disabled="busy || !categories.length" class="app-category h-8"
              @update:model-value="assignMany([app.id!], Number($event))"
            />
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style scoped>
.category-layout { display: grid; align-items: start; gap: 14px; }
.category-form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-block: 12px; }
.category-form input { flex: 1 1 130px; min-width: 0; }
.category-list, .app-list { overflow-y: auto; overscroll-behavior-y: contain; }
.category-list { max-height: min(34vh, 16rem); padding: 2px; }
.category-target { display: flex; align-items: center; gap: 4px; border-radius: var(--radius); }
.category-target + .category-target { margin-top: 3px; }
.category-link { flex: 1; min-width: 0; padding: 8px; text-align: left; border-radius: var(--radius); }
.category-link:hover, .active-category, .selected-app { background: hsl(var(--accent)); }
.drop-target { outline: 2px solid hsl(var(--primary)); outline-offset: -2px; background: hsl(var(--accent)); }
.category-actions { display: flex; align-items: center; flex-shrink: 0; padding-right: 4px; }
.scope-picker { display: flex; flex-wrap: wrap; gap: 4px; margin-block: 12px; padding: 3px; border-radius: var(--radius); background: hsl(var(--muted)); }
.scope-picker button { flex: 1 0 auto; padding: 6px 10px; border-radius: calc(var(--radius) - 2px); color: hsl(var(--muted-foreground)); }
.scope-picker button[aria-pressed=true] { background: hsl(var(--card)); box-shadow: 0 1px 3px hsl(var(--foreground) / 0.12); color: hsl(var(--foreground)); font-weight: 600; }
.scope-picker span { margin-left: 4px; font-variant-numeric: tabular-nums; }
.category-filter, .list-toolbar, .batch-toolbar { display: flex; align-items: center; gap: 8px; }
.category-filter { justify-content: space-between; margin-bottom: 8px; color: hsl(var(--muted-foreground)); font-size: 13px; }
.list-toolbar, .batch-toolbar { flex-wrap: wrap; }
.list-toolbar .search-field { flex-basis: 130px; max-width: none; }
.batch-toolbar { justify-content: space-between; margin-top: 10px; padding: 8px; border-radius: var(--radius); background: hsl(var(--accent)); }
/* Each dropdown renders an absolutely positioned hidden native select. Keep it inside the list's clipping area. */
.app-list { position: relative; max-height: clamp(12rem, calc(100dvh - 21rem), 36rem); margin-top: 12px; padding: 2px; border-top: 1px solid hsl(var(--border)); }
.app-choice { display: flex; align-items: center; gap: 6px; padding: 6px 4px; border-bottom: 1px solid hsl(var(--border)); }
.app-choice:last-child { border-bottom: 0; }
.app-choice[draggable=true] > svg { cursor: grab; }
.app-label { display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; cursor: pointer; }
.app-category { flex-shrink: 0; width: clamp(108px, 31%, 140px); }
@media (min-width: 960px) {
  .category-layout { grid-template-columns: minmax(265px, 0.62fr) minmax(0, 1fr); }
  .category-list { max-height: clamp(12rem, calc(100dvh - 17rem), 36rem); }
  .assign-panel { display: flex; flex-direction: column; max-height: max(24rem, calc(100dvh - 10rem)); }
  .assign-panel > :not(.app-list) { flex-shrink: 0; }
  .app-list { min-height: 0; }
}
</style>
