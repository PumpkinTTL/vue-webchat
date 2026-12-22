<template>
  <span
    class="v2-room-avatar"
    :class="`tone-${preset.tone}`"
    :style="avatarStyle"
    role="img"
    :aria-label="`${name || '房间'}头像：${preset.label}`"
  >
    <span v-if="preset.id === 'auto'" class="v2-room-avatar__char">{{ initial }}</span>
    <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <template v-if="preset.id === 'chat'">
        <path d="M20.5 11.5a8.5 8.5 0 0 1-12.7 7.4L3 20l1.4-4.4A8.5 8.5 0 1 1 20.5 11.5Z" />
        <path d="M8 10.5h8M8 14h5" />
      </template>
      <path v-else-if="preset.id === 'heart'" d="M12 20.5S4.4 16.2 3 10.8C2.1 7.2 4.5 4.5 7.6 4.5c2 0 3.5 1 4.4 2.5.9-1.5 2.4-2.5 4.4-2.5 3.1 0 5.5 2.7 4.6 6.3C19.6 16.2 12 20.5 12 20.5Z" />
      <template v-else-if="preset.id === 'moon'">
        <path d="M19.8 14.8A8.3 8.3 0 0 1 9.2 4.2 8.5 8.5 0 1 0 19.8 14.8Z" />
        <path d="m18 4 .65 1.35L20 6l-1.35.65L18 8l-.65-1.35L16 6l1.35-.65L18 4Z" />
      </template>
      <template v-else-if="preset.id === 'leaf'">
        <path d="M20 4C11.5 3.6 5 7.5 5 14.2c0 3.2 2.1 5.3 5.2 5.3C17.5 19.5 20 13 20 4Z" />
        <path d="M4 21c2.7-5 6.4-8.7 11.5-11.5" />
      </template>
      <template v-else-if="preset.id === 'music'">
        <path d="M9 17.5V5.2l10-2v12.3" />
        <path d="m9 9 10-2" />
        <ellipse cx="6.5" cy="17.5" rx="2.5" ry="2" />
        <ellipse cx="16.5" cy="15.5" rx="2.5" ry="2" />
      </template>
      <template v-else-if="preset.id === 'coffee'">
        <path d="M4 8h12v6.5A4.5 4.5 0 0 1 11.5 19h-3A4.5 4.5 0 0 1 4 14.5V8Z" />
        <path d="M16 10h2a3 3 0 0 1 0 6h-2M8 3v2.5M12 3v2.5" />
      </template>
      <path v-else-if="preset.id === 'star'" d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z" />
      <template v-else-if="preset.id === 'planet'">
        <circle cx="12" cy="12" r="5.5" />
        <path d="M3.4 14.7c2.2 3.2 10.7 2.7 17.1-.9 2.5-1.4 3-2.8 1.5-3.8" />
        <circle cx="14.2" cy="9.6" r="1.1" fill="currentColor" stroke="none" />
      </template>
      <template v-else>
        <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v16H7.5A2.5 2.5 0 0 0 5 21.5v-16Z" />
        <path d="M5 19a2 2 0 0 1 2-2h12M9 7h6M9 10.5h4" />
      </template>
    </svg>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { roomAvatarPreset } from '@/utils/roomAvatars'

const props = withDefaults(defineProps<{
  avatar?: string
  name?: string
  size?: number
  radius?: number
}>(), { avatar: 'auto', name: '', size: 40, radius: 11 })

const preset = computed(() => roomAvatarPreset(props.avatar))
const initial = computed(() => Array.from((props.name || '').trim())[0] || '房')
const avatarStyle = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  borderRadius: `${props.radius}px`,
  fontSize: `${Math.max(13, Math.round(props.size * 0.4))}px`,
}))
</script>

<style scoped lang="scss">
.v2-room-avatar {
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  line-height: 1;
  user-select: none;
  font-family: var(--v2-font-serif, "Noto Serif SC", serif);
  font-weight: 600;
  transition: background-color 160ms ease, color 160ms ease;

  svg {
    width: 58%;
    height: 58%;
    display: block;
  }

  &.tone-stone {
    background: var(--v2-av-stone-bg, #E8E3D9);
    color: var(--v2-av-stone-ink, #595146);
  }
  &.tone-sage {
    background: var(--v2-av-sage-bg, #DFE7E3);
    color: var(--v2-av-sage-ink, #3A574D);
  }
  &.tone-rose {
    background: var(--v2-rose-soft, rgba(184, 107, 107, 0.11));
    color: var(--v2-rose, #B86B6B);
  }
  &.tone-slate {
    background: var(--v2-slate-soft, rgba(79, 104, 125, 0.11));
    color: var(--v2-slate, #4F687D);
  }
  &.tone-ochre {
    background: var(--v2-ochre-soft, rgba(169, 121, 66, 0.11));
    color: var(--v2-ochre, #A97942);
  }
}
</style>
