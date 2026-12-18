<template>
  <V2Modal :open="open" title="版本日志" width="540px" @close="emit('update:open', false)">
    <div class="v2-vlog">
      <article v-for="ver in versions" :key="ver.version" class="v2-vlog-item">
        <div class="v2-vlog-head">
          <div class="v2-vlog-ver">
            <span class="v2-vlog-num tabular">v{{ ver.version }}</span>
            <span v-if="ver.isCurrent" class="v2-vlog-cur">当前版本</span>
          </div>
          <span class="v2-vlog-date tabular">{{ ver.date }}</span>
        </div>

        <div class="v2-vlog-groups">
          <div v-for="(items, cat) in ver.features" :key="cat" class="v2-vlog-group">
            <span class="v2-vlog-cat" :class="catTone(String(cat))">{{ cat }}</span>
            <ul>
              <li v-for="(line, idx) in items" :key="idx" v-html="line" />
            </ul>
          </div>
        </div>
      </article>
    </div>
  </V2Modal>
</template>

<script setup lang="ts">
import V2Modal from './base/V2Modal.vue'
import versionLogsData from '@/data/version-logs.json'

defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [v: boolean] }>()

const versions = versionLogsData.versions as unknown as Array<{
  version: string
  date: string
  isCurrent?: boolean
  features: Record<string, string[]>
}>

const catTone = (cat: string) => {
  if (cat.includes('新增')) return 'is-sage'
  if (cat.includes('修复')) return 'is-rose'
  return 'is-slate'
}
</script>

<style scoped lang="scss">
.v2-vlog {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.v2-vlog-item {
  padding: 14px 16px;
  border-radius: 13px;
  background: var(--v2-bg-canvas);
  border: 1px solid var(--v2-line);
}

.v2-vlog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.v2-vlog-ver {
  display: flex;
  align-items: center;
  gap: 8px;
}

.v2-vlog-num {
  font-size: 15px;
  font-weight: 600;
  color: var(--v2-ink-1);
}

.v2-vlog-cur {
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--v2-accent-soft);
  color: var(--v2-accent-ink);
  font-size: 11px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
}

.v2-vlog-date {
  font-size: 12px;
  color: var(--v2-ink-3);
}

.v2-vlog-groups {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.v2-vlog-group {
  display: flex;
  flex-direction: column;
  gap: 6px;

  ul {
    margin: 0;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    line-height: 1.58;
    color: var(--v2-ink-2);

    :deep(strong) {
      color: var(--v2-ink-1);
      font-weight: 500;
    }
  }
}

.v2-vlog-cat {
  width: fit-content;
  padding: 1px 8px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 500;

  &.is-sage  { background: var(--v2-sage-soft);  color: var(--v2-sage); }
  &.is-rose  { background: var(--v2-rose-soft);  color: var(--v2-rose); }
  &.is-slate { background: var(--v2-slate-soft); color: var(--v2-slate); }
}

.tabular { font-variant-numeric: tabular-nums; }
</style>
