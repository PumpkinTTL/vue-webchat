<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useKaraokeStore } from '@/store/karaoke'
import { useUserStore } from '@/store/user'
import { karaokeSongs } from '@/apis/karaoke'
import SongUpload from './SongUpload.vue'

interface Props {
  visible: boolean
}

defineProps<Props>()
const emit = defineEmits<{
  close: []
  select: [song: any]
}>()

const karaoke = useKaraokeStore()
const { songList, songLoading } = storeToRefs(karaoke)
const userStore = useUserStore()

const showUpload = ref(false)

const keyword = ref('')
const searchTimer = ref<ReturnType<typeof setTimeout> | null>(null)

onMounted(() => {
  void loadSongs()
})

async function loadSongs() {
  try {
    const res: any = await karaokeSongs(keyword.value)
    if (res.code === 0) {
      songList.value = res.data.list || []
    }
  } catch (e) {
    console.error('[Karaoke] 加载曲库失败', e)
  }
}

function handleSearch() {
  if (searchTimer.value) clearTimeout(searchTimer.value)
  searchTimer.value = setTimeout(() => {
    void loadSongs()
  }, 300)
}

function formatDuration(ms?: number) {
  if (!ms) return '--:--'
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  const sec = s % 60
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

function handleSelect(song: any) {
  emit('select', song)
  emit('close')
}

const isEmpty = computed(() => !songLoading.value && songList.value.length === 0)
</script>

<template>
  <Teleport to="body">
    <Transition name="song-fade">
      <div v-if="visible" class="song-picker">
        <div class="song-picker__mask" @click="emit('close')" />

        <div class="song-picker__panel">
          <header class="song-picker__header">
            <h3 class="song-picker__title">选择歌曲</h3>
            <div class="song-picker__actions">
              <button
                v-if="userStore.isAdmin"
                class="song-picker__upload"
                @click="showUpload = true"
              >
                上传歌曲
              </button>
              <button class="song-picker__close" @click="emit('close')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M18 6L6 18M6 6l12 12" stroke-linecap="round" />
                </svg>
              </button>
            </div>
          </header>

          <div class="song-picker__search">
            <svg class="song-picker__search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8" />
              <path d="M21 21l-4.35-4.35" stroke-linecap="round" />
            </svg>
            <input
              v-model="keyword"
              class="song-picker__input"
              type="text"
              placeholder="搜索歌名或歌手"
              @input="handleSearch"
            />
          </div>

          <div class="song-picker__list">
            <div v-if="songLoading" class="song-picker__hint">加载中…</div>
            <div v-else-if="isEmpty" class="song-picker__hint">
              曲库还是空的
            </div>

            <button
              v-for="item in songList"
              :key="item.id"
              class="song-item"
              @click="handleSelect(item)"
            >
              <div class="song-item__cover">
                <img v-if="item.cover_url" :src="item.cover_url" :alt="item.title" />
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M9 18V5l12-2v13" stroke-linecap="round" />
                  <circle cx="6" cy="18" r="3" />
                  <circle cx="18" cy="16" r="3" />
                </svg>
              </div>

              <div class="song-item__info">
                <div class="song-item__title">{{ item.title }}</div>
                <div class="song-item__artist">{{ item.artist || '未知歌手' }}</div>
              </div>

              <div class="song-item__meta">
                <span class="song-item__duration">{{ formatDuration(item.duration_ms) }}</span>
                <span v-if="!item.lyrics_text && !item.lyrics_url" class="song-item__no-lyrics">无歌词</span>
              </div>
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <SongUpload v-model:visible="showUpload" @created="loadSongs" />
  </Teleport>
</template>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.song-picker {
  position: fixed;
  inset: 0;
  z-index: $z-index-modal;
  display: flex;
  align-items: center;
  justify-content: center;
}

.song-picker__mask {
  position: absolute;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
}

.song-picker__panel {
  position: relative;
  width: 100%;
  max-width: 480px;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  border-radius: $border-radius-xl;
  background: $bg-color-elevated;
  border: 1px solid $border-base;
  box-shadow: $box-shadow-xl;
  overflow: hidden;
}

.song-picker__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $spacing-md $spacing-lg;
  border-bottom: 1px solid $border-light;
  flex-shrink: 0;
}

.song-picker__title {
  font-size: $font-size-lg;
  font-weight: $font-weight-semibold;
  color: $text-primary;
  margin: 0;
}

.song-picker__actions {
  display: flex;
  align-items: center;
  gap: $spacing-sm;
}

.song-picker__upload {
  height: 32px;
  padding: 0 $spacing-sm;
  border: 1px solid $primary-color;
  border-radius: $border-radius-sm;
  background: transparent;
  color: $primary-color;
  font-size: $font-size-xs;
  cursor: pointer;
  transition: background $transition-fast, color $transition-fast;

  &:hover {
    background: $primary-color;
    color: #fff;
  }
}

.song-picker__close {
  width: 32px;
  height: 32px;
  border-radius: $border-radius-sm;
  border: none;
  background: transparent;
  color: $text-placeholder;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background $transition-fast, color $transition-fast;

  svg {
    width: 18px;
    height: 18px;
  }

  &:hover {
    background: $bg-color-page;
    color: $text-secondary;
  }
}

.song-picker__search {
  position: relative;
  padding: $spacing-md $spacing-lg $spacing-sm;
  flex-shrink: 0;
}

.song-picker__search-icon {
  position: absolute;
  left: calc(#{$spacing-lg} + 10px);
  top: 50%;
  transform: translateY(-30%);
  width: 16px;
  height: 16px;
  color: $text-placeholder;
  pointer-events: none;
}

.song-picker__input {
  width: 100%;
  height: 40px;
  padding: 0 $spacing-md 0 36px;
  border-radius: $border-radius-base;
  border: 1px solid $border-base;
  background: $bg-color-page;
  color: $text-primary;
  font-size: $font-size-sm;
  font-family: inherit;
  outline: none;
  transition: border-color $transition-fast, background $transition-fast;

  &::placeholder {
    color: $text-placeholder;
  }

  &:focus {
    border-color: $primary-color;
    background: $bg-color-elevated;
  }
}

.song-picker__list {
  flex: 1;
  overflow-y: auto;
  padding: 0 $spacing-sm $spacing-md;
}

.song-picker__hint {
  padding: $spacing-2xl;
  text-align: center;
  color: $text-placeholder;
  font-size: $font-size-sm;
}

.song-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: $spacing-md;
  padding: $spacing-sm $spacing-md;
  border: none;
  border-radius: $border-radius-base;
  background: transparent;
  cursor: pointer;
  text-align: left;
  font-family: inherit;
  transition: background $transition-fast;

  &:hover {
    background: $bg-color-page;
  }
}

.song-item__cover {
  width: 44px;
  height: 44px;
  border-radius: $border-radius-sm;
  background: $bg-color-page;
  display: flex;
  align-items: center;
  justify-content: center;
  color: $text-placeholder;
  flex-shrink: 0;
  overflow: hidden;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  svg {
    width: 20px;
    height: 20px;
  }
}

.song-item__info {
  flex: 1;
  min-width: 0;
}

.song-item__title {
  font-size: $font-size-sm;
  font-weight: $font-weight-medium;
  color: $text-primary;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.song-item__artist {
  font-size: $font-size-xs;
  color: $text-tertiary;
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.song-item__meta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  flex-shrink: 0;
}

.song-item__duration {
  font-size: $font-size-xs;
  color: $text-tertiary;
  font-variant-numeric: tabular-nums;
}

.song-item__no-lyrics {
  font-size: 11px;
  color: $warning-color;
}

/* 过渡 */
.song-fade-enter-active,
.song-fade-leave-active {
  transition: opacity $transition-base;
}

.song-fade-enter-from,
.song-fade-leave-to {
  opacity: 0;
}

/* 深色 */
:global(.dark-mode) {
  .song-picker__panel {
    background: $bg-color-elevated-dark;
    border-color: $border-base-dark;
  }

  .song-picker__header {
    border-bottom-color: $border-base-dark;
  }

  .song-picker__title {
    color: $text-primary-dark;
  }

  .song-picker__close:hover {
    background: $bg-color-page-dark;
    color: $text-secondary-dark;
  }

  .song-picker__input {
    background: $bg-color-page-dark;
    border-color: $border-base-dark;
    color: $text-primary-dark;

    &:focus {
      background: $bg-color-elevated-dark;
    }
  }

  .song-item:hover {
    background: $bg-color-page-dark;
  }

  .song-item__cover {
    background: $bg-color-page-dark;
  }

  .song-item__title {
    color: $text-primary-dark;
  }

  .song-item__artist,
  .song-item__duration {
    color: $text-tertiary-dark;
  }
}

/* 移动端 */
@media (max-width: 480px) {
  .song-picker__panel {
    max-width: calc(100vw - 32px);
    max-height: 75vh;
  }
}
</style>
