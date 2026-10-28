<script setup lang="ts">
import { ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { karaokeOnlineSongs, karaokeImportOnline } from '@/apis/karaoke'

interface Props {
  visible: boolean
}

const props = defineProps<Props>()
const emit = defineEmits<{
  'update:visible': [value: boolean]
  imported: [id: number]
}>()

const keyword = ref('')
const loading = ref(false)
const configured = ref(true)
const list = ref<any[]>([])
const importingKey = ref('')

async function search() {
  loading.value = true
  try {
    const res: any = await karaokeOnlineSongs(keyword.value)
    if (res.code === 0) {
      configured.value = !!res.data?.configured
      list.value = res.data?.list || []
    } else {
      message.error(res.msg || '搜索失败')
    }
  } catch (e: any) {
    message.error(e?.message || '搜索失败')
  } finally {
    loading.value = false
  }
}

function close() {
  emit('update:visible', false)
}

watch(
  () => props.visible,
  (visible) => {
    if (visible) void search()
  }
)

async function importItem(item: any) {
  if (!item?.key || importingKey.value) return
  importingKey.value = item.key
  try {
    const res: any = await karaokeImportOnline(item.key)
    if (res.code === 0) {
      message.success('已导入到曲库')
      emit('imported', Number(res.data?.id || 0))
      close()
    } else {
      message.error(res.msg || '导入失败')
    }
  } catch (e: any) {
    message.error(e?.message || '导入失败')
  } finally {
    importingKey.value = ''
  }
}

function formatDuration(ms: number): string {
  if (!ms) return '--:--'
  const total = Math.floor(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
</script>

<template>
  <Teleport to="body">
    <Transition name="online-fade">
      <div v-if="visible" class="online-modal">
        <div class="online-modal__mask" @click="close" />
        <div class="online-modal__panel">
          <header class="online-header">
            <div>
              <h3>在线曲库</h3>
              <p>导入后保存到本地曲库，伴奏才不会因跨域静音</p>
            </div>
            <button class="online-close" @click="close">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 6L6 18M6 6l12 12" stroke-linecap="round" />
              </svg>
            </button>
          </header>

          <div class="online-search">
            <input
              v-model="keyword"
              type="text"
              placeholder="搜索歌名 / 歌手"
              @keyup.enter="search"
            />
            <button :disabled="loading" @click="search">{{ loading ? '搜索中…' : '搜索' }}</button>
          </div>

          <div v-if="!configured" class="online-hint">
            在线曲源未配置：在后台 `.env` 设置 `KARAOKE_CATALOG_URL`（catalog.json 地址）。
          </div>
          <div v-else class="online-hint">
            曲源由 `KARAOKE_CATALOG_URL` 提供；首次导入会下载到本地，超过 50MB 或非音频会被拒绝。
          </div>

          <div class="online-list">
            <div v-if="loading" class="online-empty">搜索中…</div>
            <div v-else-if="!list.length" class="online-empty">没有结果</div>
            <div v-for="item in list" :key="item.key" class="online-item">
              <div class="online-item__main">
                <div class="online-item__title">{{ item.title }}</div>
                <div class="online-item__meta">
                  {{ item.artist || '未知歌手' }} · {{ formatDuration(item.duration_ms) }}
                  <span v-if="item.has_lyrics"> · 有歌词</span>
                </div>
              </div>
              <button
                class="online-item__btn"
                :disabled="!!importingKey"
                @click="importItem(item)"
              >
                {{ importingKey === item.key ? '导入中…' : '导入并点歌' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.online-modal {
  position: fixed;
  inset: 0;
  z-index: $z-index-modal;
  display: flex;
  align-items: center;
  justify-content: center;
}

.online-modal__mask {
  position: absolute;
  inset: 0;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(6px);
}

.online-modal__panel {
  position: relative;
  width: min(520px, calc(100vw - 32px));
  max-height: min(620px, calc(100vh - 48px));
  display: flex;
  flex-direction: column;
  background: $bg-color-elevated;
  border: 1px solid $border-base;
  border-radius: $border-radius-xl;
  box-shadow: $box-shadow-xl;
  overflow: hidden;
}

:global(.dark-mode) .online-modal__panel {
  background: $bg-color-elevated-dark;
  border-color: $border-base-dark;
  box-shadow: $box-shadow-lg-dark;
}

.online-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: $spacing-md;
  padding: $spacing-lg;
  border-bottom: 1px solid $border-light;

  h3 {
    margin: 0;
    font-family: $font-family-heading;
    font-size: $font-size-lg;
    font-weight: $font-weight-semibold;
    color: $text-primary;
  }

  p {
    margin: 4px 0 0;
    font-size: $font-size-xs;
    color: $text-tertiary;
  }
}

:global(.dark-mode) .online-header {
  border-bottom-color: $border-base-dark;

  h3 { color: $text-primary-dark; }
  p { color: $text-tertiary-dark; }
}

.online-close {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: $border-radius-round;
  background: transparent;
  color: $text-tertiary;
  cursor: pointer;

  svg { width: 16px; height: 16px; }

  &:hover {
    background: $bg-color-page;
    color: $text-secondary;
  }
}

.online-search {
  display: flex;
  gap: $spacing-sm;
  padding: $spacing-md $spacing-lg 0;

  input {
    flex: 1;
    height: 34px;
    padding: 0 10px;
    border: 1px solid $border-base;
    border-radius: $border-radius-sm;
    background: $bg-color;
    color: $text-primary;
    font-size: $font-size-sm;
    outline: none;

    &:focus { border-color: $primary-color; }
  }

  button {
    height: 34px;
    padding: 0 $spacing-md;
    border: none;
    border-radius: $border-radius-sm;
    background: $primary-color;
    color: #fff;
    font-size: $font-size-sm;
    cursor: pointer;

    &:disabled { opacity: 0.6; cursor: not-allowed; }
  }
}

:global(.dark-mode) .online-search input {
  background: $bg-color-dark;
  border-color: $border-base-dark;
  color: $text-primary-dark;
}

.online-hint {
  padding: $spacing-sm $spacing-lg;
  font-size: $font-size-xs;
  color: $text-tertiary;
  line-height: 1.5;
}

.online-list {
  flex: 1;
  min-height: 120px;
  overflow-y: auto;
  padding: 0 $spacing-lg $spacing-lg;
}

.online-empty {
  padding: $spacing-xl 0;
  text-align: center;
  font-size: $font-size-sm;
  color: $text-tertiary;
}

.online-item {
  display: flex;
  align-items: center;
  gap: $spacing-md;
  padding: $spacing-sm 0;
  border-bottom: 1px solid $border-light;

  &:last-child { border-bottom: none; }
}

:global(.dark-mode) .online-item {
  border-bottom-color: $border-base-dark;
}

.online-item__main {
  flex: 1;
  min-width: 0;
}

.online-item__title {
  font-size: $font-size-sm;
  color: $text-primary;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.online-item__meta {
  margin-top: 2px;
  font-size: $font-size-xs;
  color: $text-tertiary;
}

:global(.dark-mode) {
  .online-item__title { color: $text-primary-dark; }
  .online-item__meta { color: $text-tertiary-dark; }
}

.online-item__btn {
  flex-shrink: 0;
  height: 28px;
  padding: 0 $spacing-sm;
  border: 1px solid $primary-color;
  border-radius: $border-radius-sm;
  background: transparent;
  color: $primary-color;
  font-size: $font-size-xs;
  cursor: pointer;

  &:disabled { opacity: 0.5; cursor: not-allowed; }
}

.online-fade-enter-active,
.online-fade-leave-active {
  transition: opacity $transition-base;
}

.online-fade-enter-from,
.online-fade-leave-to {
  opacity: 0;
}

@media (max-width: 480px) {
  .online-modal__panel {
    width: calc(100vw - 24px);
    max-height: calc(100vh - 24px);
  }
}
</style>
