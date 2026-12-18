<template>
  <a-drawer title="双人笔记" :open="open" placement="right" width="min(560px, 100vw)"
    @close="emit('update:open', false)">
    <div class="notes-toolbar">
      <a-button :loading="loading" @click="loadNotes()">刷新</a-button>
      <a-button v-if="!editing" type="primary" :disabled="!canWrite" @click="editing = true">新建笔记</a-button>
    </div>

    <form v-if="editing" class="notes-form" @submit.prevent="saveNote">
      <label>标题<input v-model="draft.title" required maxlength="120" :disabled="saving" /></label>
      <label>正文<textarea v-model="draft.content" required maxlength="10000" rows="5" :disabled="saving" /></label>
      <label>链接（选填）<input v-model="draft.link" type="url" inputmode="url" maxlength="2048"
        placeholder="https://" :disabled="saving" /></label>
      <p v-if="saveError" class="notes-error" role="alert">{{ saveError }}</p>
      <div class="notes-toolbar">
        <a-button :disabled="saving" @click="editing = false">返回列表</a-button>
        <a-button type="primary" html-type="submit" :loading="saving">保存笔记</a-button>
      </div>
    </form>

    <p v-if="loadError" class="notes-error" role="alert">{{ loadError }}</p>
    <p v-else-if="loading && !notes.length" role="status">正在加载笔记…</p>
    <p v-else-if="!notes.length && !editing" class="notes-empty">还没有笔记</p>
    <ul v-if="notes.length" class="notes-list">
      <li v-for="note in notes" :key="note.id">
        <h3>{{ note.title }}</h3>
        <div class="note-meta">{{ note.author_name || '房间成员' }} · {{ note.created_at.slice(0, 16) }}</div>
        <p class="note-content">{{ note.content }}</p>
        <a v-if="note.link && /^https?:\/\//i.test(note.link)" :href="note.link" target="_blank"
          rel="noopener noreferrer" class="note-link">{{ note.link }}</a>
      </li>
    </ul>
    <a-button v-if="nextPage !== null" block :loading="loading" @click="loadNotes(nextPage)">加载更早的笔记</a-button>
  </a-drawer>
</template>

<script setup lang="ts">
import { onBeforeUnmount, reactive, ref, watch } from 'vue'
import { createRoomNote, getRoomNotes } from '@/apis/room'
import type { RoomNote } from '@/apis/room'

const props = defineProps<{ open: boolean; roomId: number }>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const notes = ref<RoomNote[]>([])
const nextPage = ref<number | null>(null)
const draft = reactive({ title: '', content: '', link: '' })
const editing = ref(false)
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
    const result = await createRoomNote(props.roomId, { title, content, link })
    if (disposed) return
    if (result.code !== 0) {
      saveError.value = result.msg || '保存失败，请重试'
      if (result.code === 403 && props.open) await loadNotes()
      return
    }
    Object.assign(draft, { title: '', content: '', link: '' })
    editing.value = false
    if (props.open) await loadNotes()
  } catch {
    saveError.value = '保存失败，请重试'
  } finally {
    saving.value = false
  }
}

watch(() => props.open, (open) => {
  if (open) {
    canWrite.value = false
    notes.value = []
    nextPage.value = null
    void loadNotes()
  } else {
    pendingLoad?.abort()
  }
}, { immediate: true })
onBeforeUnmount(() => {
  disposed = true
  pendingLoad?.abort()
})
</script>

<style scoped lang="scss">
.notes-toolbar {
  display: flex;
  justify-content: flex-end;
  gap: $spacing-sm;
}

.notes-form {
  display: grid;
  gap: $spacing-md;
  margin-block: $spacing-md;

  label {
    display: grid;
    gap: $spacing-xs;
  }

  input, textarea {
    width: 100%;
    min-height: $control-height-touch;
    padding: $spacing-sm $spacing-md;
    border: 1px solid $border-base;
    border-radius: $border-radius-base;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: $font-size-lg;
  }

  textarea { resize: vertical; }
}

.notes-list {
  padding: 0;
  margin: $spacing-md 0;
  list-style: none;

  li {
    padding-block: $spacing-md;
    border-bottom: 1px solid $border-hairline;
  }

  h3 {
    margin: 0;
    color: inherit;
    font-size: $font-size-lg;
    overflow-wrap: anywhere;
  }
}

.note-meta {
  margin-top: $spacing-xs;
  font-size: $font-size-xs;
  font-variant-numeric: tabular-nums;
  color: $text-secondary;
}

.notes-empty { margin-top: $spacing-md; color: $text-secondary; }
.notes-error { margin: $spacing-sm 0; color: $danger-color; }
.note-content { margin: $spacing-sm 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.note-link { overflow-wrap: anywhere; text-decoration: underline; }

:global(.dark-mode) .notes-form input,
:global(.dark-mode) .notes-form textarea { border-color: $border-base-dark; }
:global(.dark-mode) .notes-list li { border-color: $border-hairline-dark; }
:global(.dark-mode) .note-meta,
:global(.dark-mode) .notes-empty { color: $text-secondary-dark; }
</style>
