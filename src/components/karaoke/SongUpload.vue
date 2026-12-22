<script setup lang="ts">
import { ref, computed } from 'vue'
import { v2Toast as message } from '@/v2/composables/useV2Feedback'
import { karaokeCreateSong } from '@/apis/karaoke'
import V2Select from '@/v2/components/base/V2Select.vue'

interface Props {
  visible: boolean
}

defineProps<Props>()
const emit = defineEmits<{
  'update:visible': [v: boolean]
  created: []
}>()

/** 步骤：1 上传伴奏 → 2 填信息 → 3 加歌词 → 完成 */
const step = ref(1)

const accompanimentFile = ref<File | null>(null)
const originalFile = ref<File | null>(null)
const lyricsFile = ref<File | null>(null)
const lyricsText = ref('')

const form = ref({
  title: '',
  artist: '',
  category: '',
  language: 'zh',
  duration_ms: 0,
  intro_end_ms: 0,
  source: '',
})
const languageOptions = [
  { label: '中文', value: 'zh' },
  { label: '英文', value: 'en' },
  { label: '日文', value: 'ja' },
  { label: '粤语', value: 'yue' },
] as const

const submitting = ref(false)
const accompanimentInput = ref<HTMLInputElement>()
const originalInput = ref<HTMLInputElement>()
const lyricsInput = ref<HTMLInputElement>()

/** 音频时长探测 */
const durationText = computed(() => {
  if (!form.value.duration_ms) return '未检测'
  const s = Math.floor(form.value.duration_ms / 1000)
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
})

/** 选择伴奏文件并探测时长 */
async function handleAccompaniment(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  accompanimentFile.value = file

  // 自动填歌名（去掉扩展名）
  if (!form.value.title) {
    form.value.title = file.name.replace(/\.[^.]+$/, '')
  }

  // 探测时长
  try {
    const url = URL.createObjectURL(file)
    const audio = new Audio()
    audio.src = url
    await new Promise<void>((resolve, reject) => {
      audio.addEventListener('loadedmetadata', () => resolve())
      audio.addEventListener('error', () => reject(new Error('无法读取音频')))
      setTimeout(() => reject(new Error('超时')), 8000)
    })
    form.value.duration_ms = Math.round(audio.duration * 1000)
    URL.revokeObjectURL(url)
  } catch (err) {
    console.warn('时长探测失败', err)
  }

  step.value = 2
}

function handleOriginal(e: Event) {
  const input = e.target as HTMLInputElement
  originalFile.value = input.files?.[0] || null
}

function handleLyrics(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  lyricsFile.value = file

  // 读取内容用于预览
  const reader = new FileReader()
  reader.onload = () => {
    lyricsText.value = String(reader.result || '')
  }
  reader.readAsText(file)
}

/** 提交 */
async function handleSubmit() {
  if (!accompanimentFile.value) {
    message.warning('请先选择伴奏文件')
    return
  }
  if (!form.value.title.trim()) {
    message.warning('请填写歌名')
    return
  }

  submitting.value = true
  try {
    const fd = new FormData()
    fd.append('accompaniment', accompanimentFile.value)
    if (originalFile.value) fd.append('original', originalFile.value)
    if (lyricsFile.value) fd.append('lyrics', lyricsFile.value)
    else if (lyricsText.value.trim()) fd.append('lyrics_text', lyricsText.value)

    fd.append('title', form.value.title.trim())
    fd.append('artist', form.value.artist.trim())
    fd.append('category', form.value.category.trim())
    fd.append('language', form.value.language)
    fd.append('duration_ms', String(form.value.duration_ms))
    fd.append('intro_end_ms', String(form.value.intro_end_ms))
    fd.append('source', form.value.source.trim())

    const res: any = await karaokeCreateSong(fd)
    if (res.code === 0) {
      message.success('导入成功')
      emit('created')
      reset()
      emit('update:visible', false)
    } else {
      message.error(res.msg || '导入失败')
    }
  } catch (e: any) {
    message.error(e.message || '导入失败')
  } finally {
    submitting.value = false
  }
}

function reset() {
  step.value = 1
  accompanimentFile.value = null
  originalFile.value = null
  lyricsFile.value = null
  lyricsText.value = ''
  form.value = {
    title: '',
    artist: '',
    category: '',
    language: 'zh',
    duration_ms: 0,
    intro_end_ms: 0,
    source: '',
  }
}

function close() {
  reset()
  emit('update:visible', false)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="up-fade">
      <div v-if="visible" class="up-modal">
        <div class="up-modal__mask" @click="close" />

        <div class="up-modal__panel">
          <header class="up-modal__header">
            <div>
              <h3 class="up-modal__title">制作伴奏</h3>
              <p class="up-modal__subtitle">上传伴奏文件并配上歌词，即可用于 K 歌</p>
            </div>
            <button class="up-modal__close" @click="close">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 6L6 18M6 6l12 12" stroke-linecap="round" />
              </svg>
            </button>
          </header>

          <!-- 步骤条 -->
          <div class="up-steps">
            <div class="up-steps__item" :class="{ 'is-active': step >= 1, 'is-done': step > 1 }">
              <span class="up-steps__num">1</span>
              <span class="up-steps__label">上传伴奏</span>
            </div>
            <div class="up-steps__line" :class="{ 'is-done': step > 1 }" />
            <div class="up-steps__item" :class="{ 'is-active': step >= 2, 'is-done': step > 2 }">
              <span class="up-steps__num">2</span>
              <span class="up-steps__label">填写信息</span>
            </div>
            <div class="up-steps__line" :class="{ 'is-done': step > 2 }" />
            <div class="up-steps__item" :class="{ 'is-active': step >= 3 }">
              <span class="up-steps__num">3</span>
              <span class="up-steps__label">添加歌词</span>
            </div>
          </div>

          <div class="up-modal__body">
            <!-- 步骤 1：上传伴奏 -->
            <div v-if="step === 1" class="up-step">
              <button class="up-dropzone" @click="accompanimentInput?.click()">
                <svg class="up-dropzone__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
                <div class="up-dropzone__title">点击选择伴奏文件</div>
                <div class="up-dropzone__hint">支持 MP3 / M4A / WAV / FLAC，最大 50MB</div>
              </button>
              <input ref="accompanimentInput" type="file" accept="audio/*" style="display: none" @change="handleAccompaniment" />

              <div class="up-tip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 16v-4M12 8h.01" stroke-linecap="round" />
                </svg>
                <span>请使用你有权使用的伴奏。系统不做人声分离，需要纯伴奏文件。</span>
              </div>
            </div>

            <!-- 步骤 2：填写信息 -->
            <div v-if="step === 2" class="up-step">
              <div class="up-field">
                <label class="up-field__label">歌名 <span class="up-field__required">*</span></label>
                <input v-model="form.title" class="up-field__input" type="text" placeholder="例如：晴天" maxlength="150" />
              </div>

              <div class="up-field">
                <label class="up-field__label">歌手</label>
                <input v-model="form.artist" class="up-field__input" type="text" placeholder="例如：周杰伦" maxlength="100" />
              </div>

              <div class="up-row">
                <div class="up-field up-field--half">
                  <label class="up-field__label">时长</label>
                  <input class="up-field__input" type="text" :value="durationText" readonly />
                </div>
                <div class="up-field up-field--half">
                  <label class="up-field__label">前奏结束（毫秒）</label>
                  <input v-model.number="form.intro_end_ms" class="up-field__input" type="number" placeholder="0" min="0" />
                  <span class="up-field__hint">用于「跳过前奏」，可填 0</span>
                </div>
              </div>

              <div class="up-row">
                <div class="up-field up-field--half">
                  <label class="up-field__label">分类</label>
                  <input v-model="form.category" class="up-field__input" type="text" placeholder="流行 / 摇滚…" maxlength="50" />
                </div>
                <div class="up-field up-field--half">
                  <label class="up-field__label">语言</label>
                  <V2Select
                    class="up-select"
                    :model-value="form.language"
                    :options="languageOptions"
                    aria-label="语言"
                    @update:model-value="form.language = String($event)"
                  />
                </div>
              </div>

              <!-- 原唱（可选） -->
              <div class="up-field">
                <label class="up-field__label">原唱文件（可选）</label>
                <button class="up-mini-upload" @click="originalInput?.click()">
                  <span v-if="originalFile">{{ originalFile.name }}</span>
                  <span v-else>选择原唱文件</span>
                </button>
                <input ref="originalInput" type="file" accept="audio/*" style="display: none" @change="handleOriginal" />
                <span class="up-field__hint">用于原唱/伴奏切换，不做也可以</span>
              </div>

              <div class="up-actions">
                <button class="up-btn up-btn--ghost" @click="step = 1">上一步</button>
                <button class="up-btn up-btn--primary" @click="step = 3">下一步</button>
              </div>
            </div>

            <!-- 步骤 3：歌词 -->
            <div v-if="step === 3" class="up-step">
              <div class="up-field">
                <label class="up-field__label">歌词文件（.lrc）</label>
                <button class="up-mini-upload" @click="lyricsInput?.click()">
                  <span v-if="lyricsFile">{{ lyricsFile.name }}</span>
                  <span v-else>选择 .lrc 文件</span>
                </button>
                <input ref="lyricsInput" type="file" accept=".lrc,.txt" style="display: none" @change="handleLyrics" />
              </div>

              <div class="up-divider">或者直接粘贴</div>

              <textarea
                v-model="lyricsText"
                class="up-textarea"
                rows="10"
                placeholder="[00:12.00]第一句歌词&#10;[00:16.50]第二句歌词&#10;&#10;支持增强 LRC 逐字标签：&#10;[00:12.34]<00:12.34>今<00:12.60>天"
              />

              <div class="up-tip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 16v-4M12 8h.01" stroke-linecap="round" />
                </svg>
                <span>歌词可以之后补。没有歌词也能唱，只是不显示高亮。</span>
              </div>

              <div class="up-actions">
                <button class="up-btn up-btn--ghost" @click="step = 2">上一步</button>
                <button class="up-btn up-btn--primary" :disabled="submitting" @click="handleSubmit">
                  {{ submitting ? '导入中…' : '完成导入' }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.up-modal {
  position: fixed;
  inset: 0;
  z-index: $z-index-modal;
  display: flex;
  align-items: center;
  justify-content: center;
}

.up-modal__mask {
  position: absolute;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  backdrop-filter: blur(3px);
}

.up-modal__panel {
  position: relative;
  width: 100%;
  max-width: 560px;
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  border-radius: $border-radius-xl;
  background: $bg-color-elevated;
  border: 1px solid $border-base;
  box-shadow: $box-shadow-xl;
  overflow: hidden;
}

.up-modal__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: $spacing-lg $spacing-lg $spacing-md;
  border-bottom: 1px solid $border-light;
  flex-shrink: 0;
}

.up-modal__title {
  font-size: $font-size-lg;
  font-weight: $font-weight-semibold;
  color: $text-primary;
  margin: 0;
}

.up-modal__subtitle {
  font-size: $font-size-xs;
  color: $text-tertiary;
  margin: 4px 0 0;
}

.up-modal__close {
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
  flex-shrink: 0;

  svg {
    width: 18px;
    height: 18px;
  }

  &:hover {
    background: $bg-color-page;
    color: $text-secondary;
  }
}

/* 步骤条 */
.up-steps {
  display: flex;
  align-items: center;
  gap: $spacing-xs;
  padding: $spacing-md $spacing-lg;
  flex-shrink: 0;
}

.up-steps__item {
  display: flex;
  align-items: center;
  gap: 6px;
  opacity: 0.4;
  transition: opacity $transition-base;

  &.is-active {
    opacity: 1;
  }

  &.is-done .up-steps__num {
    background: $success-color;
    border-color: $success-color;
    color: #fff;
  }
}

.up-steps__num {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid $border-base;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  color: $text-tertiary;
  flex-shrink: 0;
}

.up-steps__label {
  font-size: $font-size-xs;
  color: $text-secondary;
  white-space: nowrap;
}

.up-steps__line {
  flex: 1;
  height: 1px;
  background: $border-base;
  transition: background $transition-base;

  &.is-done {
    background: $success-color;
  }
}

/* 内容 */
.up-modal__body {
  flex: 1;
  overflow-y: auto;
  padding: $spacing-md $spacing-lg $spacing-lg;
}

.up-step {
  display: flex;
  flex-direction: column;
  gap: $spacing-md;
}

.up-dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: $spacing-sm;
  padding: $spacing-2xl $spacing-lg;
  border: 2px dashed $border-base;
  border-radius: $border-radius-lg;
  background: transparent;
  cursor: pointer;
  transition: border-color $transition-fast, background $transition-fast;
  font-family: inherit;

  &:hover {
    border-color: $primary-color;
    background: rgba($primary-color, 0.03);
  }
}

.up-dropzone__icon {
  width: 32px;
  height: 32px;
  color: $text-placeholder;
}

.up-dropzone__title {
  font-size: $font-size-sm;
  color: $text-secondary;
  font-weight: $font-weight-medium;
}

.up-dropzone__hint {
  font-size: $font-size-xs;
  color: $text-placeholder;
}

.up-tip {
  display: flex;
  align-items: flex-start;
  gap: $spacing-xs;
  padding: $spacing-sm $spacing-md;
  border-radius: $border-radius-base;
  background: $bg-color-page;
  font-size: $font-size-xs;
  color: $text-tertiary;
  line-height: 1.6;

  svg {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    margin-top: 2px;
  }
}

.up-field {
  display: flex;
  flex-direction: column;
  gap: 6px;

  &--half {
    flex: 1;
    min-width: 0;
  }
}

.up-field__label {
  font-size: $font-size-xs;
  color: $text-secondary;
  font-weight: $font-weight-medium;
}

.up-field__required {
  color: $danger-color;
}

.up-field__input {
  height: 38px;
  padding: 0 $spacing-md;
  border-radius: $border-radius-base;
  border: 1px solid $border-base;
  background: $bg-color-page;
  color: $text-primary;
  font-size: $font-size-sm;
  font-family: inherit;
  outline: none;
  transition: border-color $transition-fast;

  &:focus {
    border-color: $primary-color;
    background: $bg-color-elevated;
  }

  &[readonly] {
    color: $text-tertiary;
    cursor: default;
  }
}

.up-select {
  --v2-select-height: 38px;
  --v2-select-radius: $border-radius-base;
  --v2-select-bg: $bg-color-page;
  --v2-select-ink: $text-primary;
  --v2-select-border: $border-base;
  --v2-select-border-hover: $primary-color;
  --v2-select-focus: $primary-color;
  --v2-select-focus-ring: rgba(103, 137, 90, 0.14);
  --v2-select-placeholder: $text-placeholder;
  --v2-select-icon: $text-tertiary;
  --v2-select-padding-x: $spacing-md;
  --v2-select-font-size: $font-size-sm;
}

.up-field__hint {
  font-size: 11px;
  color: $text-placeholder;
}

.up-row {
  display: flex;
  gap: $spacing-md;
}

.up-mini-upload {
  height: 38px;
  padding: 0 $spacing-md;
  border-radius: $border-radius-base;
  border: 1px dashed $border-base;
  background: transparent;
  color: $text-tertiary;
  font-size: $font-size-sm;
  font-family: inherit;
  cursor: pointer;
  text-align: left;
  transition: border-color $transition-fast, color $transition-fast;

  &:hover {
    border-color: $primary-color;
    color: $primary-color;
  }
}

.up-divider {
  text-align: center;
  font-size: 11px;
  color: $text-placeholder;
  position: relative;

  &::before,
  &::after {
    content: '';
    position: absolute;
    top: 50%;
    width: 40%;
    height: 1px;
    background: $border-light;
  }

  &::before { left: 0; }
  &::after { right: 0; }
}

.up-textarea {
  width: 100%;
  padding: $spacing-md;
  border-radius: $border-radius-base;
  border: 1px solid $border-base;
  background: $bg-color-page;
  color: $text-primary;
  font-size: $font-size-xs;
  font-family: 'SF Mono', Monaco, Consolas, monospace;
  line-height: 1.7;
  outline: none;
  resize: vertical;
  transition: border-color $transition-fast;

  &:focus {
    border-color: $primary-color;
    background: $bg-color-elevated;
  }
}

.up-actions {
  display: flex;
  gap: $spacing-sm;
  justify-content: flex-end;
  padding-top: $spacing-sm;
}

.up-btn {
  height: 38px;
  padding: 0 $spacing-lg;
  border-radius: $border-radius-base;
  border: 1px solid transparent;
  font-size: $font-size-sm;
  font-family: inherit;
  cursor: pointer;
  transition: background $transition-fast;

  &--ghost {
    background: $bg-color-page;
    border-color: $border-base;
    color: $text-secondary;

    &:hover {
      background: $border-light;
    }
  }

  &--primary {
    background: $primary-color;
    color: #fff;

    &:hover:not(:disabled) {
      background: $primary-hover;
    }

    &:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
  }
}

/* 过渡 */
.up-fade-enter-active,
.up-fade-leave-active {
  transition: opacity $transition-base;
}

.up-fade-enter-from,
.up-fade-leave-to {
  opacity: 0;
}

/* 深色 */
.dark-mode {
  .up-modal__panel {
    background: $bg-color-elevated-dark;
    border-color: $border-base-dark;
  }

  .up-modal__header {
    border-bottom-color: $border-base-dark;
  }

  .up-modal__title {
    color: $text-primary-dark;
  }

  .up-steps__num {
    border-color: $border-base-dark;
    color: $text-tertiary-dark;
  }

  .up-steps__label {
    color: $text-secondary-dark;
  }

  .up-steps__line {
    background: $border-base-dark;
  }

  .up-dropzone {
    border-color: $border-base-dark;

    &:hover {
      border-color: $primary-color;
    }
  }

  .up-tip {
    background: $bg-color-page-dark;
    color: $text-tertiary-dark;
  }

  .up-field__input,
  .up-textarea {
    background: $bg-color-page-dark;
    border-color: $border-base-dark;
    color: $text-primary-dark;

    &:focus {
      background: $bg-color-elevated-dark;
    }
  }

  .up-select {
    --v2-select-bg: $bg-color-page-dark;
    --v2-select-ink: $text-primary-dark;
    --v2-select-border: $border-base-dark;
    --v2-select-border-hover: $primary-color;
    --v2-select-icon: $text-tertiary-dark;
    --v2-select-placeholder: $text-placeholder-dark;
  }

  .up-mini-upload {
    border-color: $border-base-dark;
    color: $text-tertiary-dark;
  }

  .up-divider {
    color: $text-placeholder-dark;

    &::before,
    &::after {
      background: $border-base-dark;
    }
  }

  .up-btn--ghost {
    background: $bg-color-page-dark;
    border-color: $border-base-dark;
    color: $text-secondary-dark;
  }
}

/* 移动端 */
@media (max-width: 480px) {
  .up-modal__panel {
    max-width: calc(100vw - 24px);
    max-height: 92vh;
  }

  .up-steps__label {
    display: none;
  }

  .up-row {
    flex-direction: column;
  }
}
</style>
