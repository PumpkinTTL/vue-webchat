<template>
  <aside class="v2-notes" :class="{ 'is-open': open }" aria-label="双人笔记">
    <div class="v2-notes__inner">
      <header class="v2-notes__head">
        <h3>双人笔记</h3>
        <div class="v2-notes__head-actions">
          <button
            type="button"
            class="v2-notes__icon-btn"
            :disabled="loading"
            title="刷新"
            aria-label="刷新笔记"
            @click="loadNotes()"
          >
            <svg :class="{ 'v2-spin': loading }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 3v6h-6M3 21v-6h6" />
              <path d="M3.5 11A8.5 8.5 0 0 1 18.7 6.3L21 9M20.5 13A8.5 8.5 0 0 1 5.3 17.7L3 15" />
            </svg>
          </button>
          <button
            type="button"
            class="v2-notes__icon-btn"
            title="关闭"
            aria-label="关闭双人笔记"
            @click="emit('update:open', false)"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </header>

      <div class="v2-notes__body">
        <!-- 新建表单 -->
        <form v-if="editing" class="v2-notes-form" @submit.prevent="saveNote">
          <strong class="v2-notes-form__title">{{ editingNoteId ? '编辑笔记' : '新建笔记' }}</strong>
          <label class="v2-field">
            <span>标题</span>
            <input v-model="draft.title" required maxlength="120" placeholder="给笔记起个标题" :disabled="saving" />
          </label>
          <label class="v2-field">
            <span>正文</span>
            <textarea v-model="draft.content" required maxlength="10000" rows="5" placeholder="记录想留下的内容…" :disabled="saving" />
          </label>
          <label class="v2-field">
            <span>链接（选填）</span>
            <input v-model="draft.link" type="url" inputmode="url" maxlength="2048" placeholder="https://" :disabled="saving" />
          </label>

          <p v-if="saveError" class="v2-notes__err" role="alert">{{ saveError }}</p>

          <div class="v2-notes-form__actions">
            <button type="button" class="v2-btn-ghost" :disabled="saving" @click="cancelEdit">取消</button>
            <button type="submit" class="v2-btn-primary" :disabled="saving">
              {{ saving ? '保存中…' : '保存笔记' }}
            </button>
          </div>
        </form>

        <!-- 错误 / 加载 / 空状态 -->
        <p v-if="loadError" class="v2-notes__err" role="alert">{{ loadError }}</p>
        <p v-else-if="loading && !notes.length" class="v2-notes__hint" role="status">正在加载笔记…</p>
        <div v-else-if="!notes.length && !editing" class="v2-notes__empty">
          <div class="v2-notes__empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            </svg>
          </div>
          <strong>还没有双人笔记</strong>
          <span>把约会清单、灵感片段或共同纪念写在这里</span>
        </div>

        <!-- 笔记卡片列表 -->
        <ul v-if="notes.length" class="v2-notes__list">
          <li v-for="note in notes" :key="note.id" class="v2-note-card">
            <div class="v2-note-card__head">
              <h4 class="v2-note-card__title">{{ note.title }}</h4>
              <button
                v-if="note.author_id === currentUserId"
                type="button"
                class="v2-note-card__edit"
                @click="beginEdit(note)"
              >编辑</button>
            </div>
            <p class="v2-note-card__content">{{ note.content }}</p>
            <div class="v2-note-card__meta tabular">
              <span>{{ note.author_name || '房间成员' }} · {{ note.created_at.slice(0, 16) }}</span>
              <a
                v-if="note.link && /^https?:\/\//i.test(note.link)"
                :href="note.link"
                target="_blank"
                rel="noopener noreferrer"
                class="v2-note-card__link"
              >
                打开链接 ↗
              </a>
            </div>
          </li>
        </ul>

        <button
          v-if="nextPage !== null"
          type="button"
          class="v2-notes__more"
          :disabled="loading"
          @click="loadNotes(nextPage)"
        >
          {{ loading ? '加载中…' : '加载更早的笔记' }}
        </button>
      </div>

      <footer v-if="!editing" class="v2-notes__foot">
        <button
          type="button"
          class="v2-btn-primary v2-btn-block"
          :disabled="!canWrite"
          @click="editing = true"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>记一条新笔记</span>
        </button>
      </footer>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { onBeforeUnmount, reactive, ref, watch } from 'vue'
import { createRoomNote, getRoomNotes, updateRoomNote } from '@/apis/room'
import type { RoomNote } from '@/apis/room'
import { getUserInfo } from '@/utils/storage'

const props = defineProps<{ open: boolean; roomId: number }>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()

const notes = ref<RoomNote[]>([])
const nextPage = ref<number | null>(null)
const draft = reactive({ title: '', content: '', link: '' })
const editing = ref(false)
const editingNoteId = ref<number | null>(null)
const currentUserId = Number(getUserInfo()?.id || 0)
const loading = ref(false)
const saving = ref(false)
const canWrite = ref(false)
const loadError = ref('')
const saveError = ref('')
let pendingLoad: AbortController | undefined
let disposed = false

async function loadNotes(before: number | null = null) {
  pendingLoad?.abort()
  const load = new AbortController()
  pendingLoad = load
  loading.value = true
  loadError.value = ''
  try {
    const result = await getRoomNotes(props.roomId, before, load.signal)
    if (load.signal.aborted) return
    if (result.code !== 0 || !result.data) {
      if (result.code === 403) {
        notes.value = []
        nextPage.value = null
        canWrite.value = false
      }
      loadError.value = result.msg || '加载失败，请重试'
      return
    }
    canWrite.value = true
    notes.value = before ? [...notes.value, ...result.data.notes] : result.data.notes
    nextPage.value = result.data.next
  } catch {
    if (!load.signal.aborted) loadError.value = '加载失败，请重试'
  } finally {
    if (pendingLoad === load) {
      loading.value = false
      pendingLoad = undefined
    }
  }
}

async function saveNote() {
  if (saving.value || !canWrite.value) return
  const title = draft.title.trim()
  const content = draft.content.trim()
  let link = draft.link.trim()
  saveError.value = ''
  if (!title || !content) {
    saveError.value = '请填写标题和正文'
    return
  }
  if (link) {
    try {
      const url = new URL(link)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error()
      link = url.href
    } catch {
      saveError.value = '请输入有效的 HTTP 或 HTTPS 链接'
      return
    }
  }

  saving.value = true
  try {
    const result = editingNoteId.value
      ? await updateRoomNote(props.roomId, editingNoteId.value, { title, content, link })
      : await createRoomNote(props.roomId, { title, content, link })
    if (disposed) return
    if (result.code !== 0) {
      saveError.value = result.msg || '保存失败，请重试'
      if (result.code === 403 && props.open) await loadNotes()
      return
    }
    Object.assign(draft, { title: '', content: '', link: '' })
    editing.value = false
    editingNoteId.value = null
    if (props.open) await loadNotes()
  } catch {
    saveError.value = '保存失败，请重试'
  } finally {
    saving.value = false
  }
}

function beginEdit(note: RoomNote) {
  if (note.author_id !== currentUserId) return
  editingNoteId.value = note.id
  Object.assign(draft, { title: note.title, content: note.content, link: note.link || '' })
  saveError.value = ''
  editing.value = true
}

function cancelEdit() {
  editing.value = false
  editingNoteId.value = null
  Object.assign(draft, { title: '', content: '', link: '' })
  saveError.value = ''
}

watch(
  () => props.open,
  open => {
    if (open) {
      canWrite.value = false
      notes.value = []
      nextPage.value = null
      editing.value = false
      editingNoteId.value = null
      void loadNotes()
    } else {
      pendingLoad?.abort()
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  disposed = true
  pendingLoad?.abort()
})
</script>

<style scoped lang="scss">
// 桌面端：纯扁平右侧平铺推开栏（零投影、零模糊遮罩）
.v2-notes {
  width: 0;
  overflow: hidden;
  background: var(--v2-bg-canvas);
  border-left: 0 solid var(--v2-line);
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  transition: width 220ms cubic-bezier(0.22, 1, 0.36, 1), border-left-width 220ms ease;

  &.is-open {
    width: 328px;
    border-left-width: 1px;
  }
}

.v2-notes__inner {
  width: 328px;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.v2-notes__head {
  height: var(--v2-header-h);
  padding: 0 12px 0 18px;
  border-bottom: 1px solid var(--v2-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;

  h3 {
    margin: 0;
    font-family: var(--v2-font-serif);
    font-size: 16px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--v2-ink-1);
  }
}

.v2-notes__head-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.v2-notes__icon-btn {
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;

  svg {
    width: 16px;
    height: 16px;
  }

  &:hover:not(:disabled) {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }
}

.v2-notes__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;

  &::-webkit-scrollbar {
    width: 5px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(128, 120, 108, 0.22);
    border-radius: 999px;
  }
}

.v2-notes-form {
  background: var(--v2-bg-surface);
  border: 1px solid var(--v2-line);
  border-radius: 13px;
  padding: 13px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.v2-notes-form__title {
  font-size: 13px;
  color: var(--v2-ink-1);
}

.v2-field {
  display: flex;
  flex-direction: column;
  gap: 5px;

  span {
    font-size: 12px;
    color: var(--v2-ink-2);
  }

  input,
  textarea {
    width: 100%;
    padding: 8px 10px;
    border-radius: 9px;
    border: 1px solid var(--v2-line-strong);
    background: var(--v2-bg-canvas);
    color: var(--v2-ink-1);
    font: inherit;
    font-size: 13px;
    outline: none;
    resize: vertical;

    &:focus {
      border-color: var(--v2-accent-ink);
    }
  }
}

.v2-notes-form__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.v2-notes__err {
  margin: 0;
  font-size: 12.5px;
  color: var(--v2-danger);
}

.v2-notes__hint {
  margin: 24px 0;
  text-align: center;
  font-size: 13px;
  color: var(--v2-ink-3);
}

.v2-notes__empty {
  flex: 1;
  min-height: 220px;
  padding: 24px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;

  strong {
    font-size: 14px;
    font-weight: 600;
    color: var(--v2-ink-1);
  }

  span {
    font-size: 12px;
    line-height: 1.55;
    color: var(--v2-ink-3);
    max-width: 210px;
  }
}

.v2-notes__empty-icon {
  width: 44px;
  height: 44px;
  border-radius: 13px;
  background: var(--v2-rose-soft);
  color: var(--v2-rose);
  display: grid;
  place-items: center;
  margin-bottom: 4px;

  svg {
    width: 20px;
    height: 20px;
  }
}

.v2-notes__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.v2-note-card {
  background: var(--v2-bg-surface);
  border: 1px solid var(--v2-line);
  border-radius: 14px;
  padding: 13px 14px;
  transition: border-color 140ms ease;

  &:hover {
    border-color: var(--v2-line-strong);
  }
}

.v2-note-card__title {
  margin: 0;
  font-family: var(--v2-font-serif);
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  color: var(--v2-ink-1);
  display: flex;
  align-items: center;
  gap: 7px;

  &::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--v2-rose);
    flex-shrink: 0;
  }
}

.v2-note-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.v2-note-card__edit {
  border: 0;
  padding: 2px 5px;
  border-radius: 5px;
  background: transparent;
  color: var(--v2-accent-ink);
  font-size: 11px;
  cursor: pointer;
}

.v2-note-card__content {
  margin: 0 0 9px;
  font-size: 12.5px;
  line-height: 1.62;
  color: var(--v2-ink-2);
  white-space: pre-wrap;
  word-break: break-word;
}

.v2-note-card__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--v2-ink-3);
}

.v2-note-card__link {
  color: var(--v2-accent-ink);
  text-decoration: underline;
  text-underline-offset: 3px;
  flex-shrink: 0;
}

.v2-notes__more {
  height: 32px;
  border-radius: 9px;
  border: 1px solid var(--v2-line);
  background: var(--v2-bg-surface);
  color: var(--v2-ink-2);
  font-size: 12px;
  cursor: pointer;

  &:hover:not(:disabled) {
    color: var(--v2-ink-1);
    border-color: var(--v2-line-strong);
  }
}

.v2-notes__foot {
  padding: 12px 14px calc(14px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--v2-line);
  flex-shrink: 0;
}

.v2-btn-primary,
.v2-btn-ghost {
  height: 34px;
  padding: 0 14px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  transition: background-color 140ms ease;

  svg {
    width: 15px;
    height: 15px;
  }
}

.v2-btn-primary {
  border: none;
  background: var(--v2-accent);
  color: var(--v2-ink-on-accent);

  &:hover:not(:disabled) {
    background: var(--v2-accent-hover);
  }

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
}

.v2-btn-ghost {
  border: 1px solid var(--v2-line-strong);
  background: transparent;
  color: var(--v2-ink-2);

  &:hover:not(:disabled) {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }
}

.v2-btn-block {
  width: 100%;
  height: 36px;
}

.v2-spin {
  animation: v2-notes-spin 0.9s linear infinite;
}

@keyframes v2-notes-spin {
  to { transform: rotate(360deg); }
}

.tabular {
  font-variant-numeric: tabular-nums;
}

@media (max-width: 768px) {
  .v2-notes {
    position: absolute;
    inset: 0;
    z-index: 40;
    width: 100%;
    border-left: none;
    transform: translateX(100%);
    transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);

    &.is-open {
      width: 100%;
      transform: translateX(0);
    }
  }

  .v2-notes__inner {
    width: 100%;
  }
}
</style>
