<template>
  <div class="v2-room-avatar-picker" role="radiogroup" :aria-label="ariaLabel">
    <button
      v-for="preset in ROOM_AVATAR_PRESETS"
      :key="preset.id"
      type="button"
      class="v2-room-avatar-option"
      :class="{ 'is-selected': current === preset.id }"
      role="radio"
      :aria-checked="current === preset.id"
      :aria-label="`房间头像：${preset.label}`"
      :disabled="disabled"
      @click="emit('update:modelValue', preset.id)"
    >
      <V2RoomAvatar :avatar="preset.id" :name="name" :size="32" :radius="10" />
      <span>{{ preset.label }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { normalizeRoomAvatar, ROOM_AVATAR_PRESETS } from '@/utils/roomAvatars'
import V2RoomAvatar from './V2RoomAvatar.vue'

const props = withDefaults(defineProps<{
  modelValue?: string
  name?: string
  disabled?: boolean
  ariaLabel?: string
}>(), { modelValue: 'auto', name: '', disabled: false, ariaLabel: '选择房间头像' })

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const current = computed(() => normalizeRoomAvatar(props.modelValue))
</script>

<style scoped lang="scss">
.v2-room-avatar-picker {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(50px, 1fr));
  gap: 7px;
}

.v2-room-avatar-option {
  min-width: 0;
  padding: 6px 4px 5px;
  border: 1px solid transparent;
  border-radius: 11px;
  background: var(--v2-bg-pill, rgba(0, 0, 0, 0.028));
  color: var(--v2-ink-2, #5F5F5C);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  line-height: 1.2;
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;

  &:hover:not(:disabled) {
    background: var(--v2-bg-pill-hover, rgba(0, 0, 0, 0.05));
  }

  &.is-selected {
    border-color: var(--v2-accent, #67895A);
    background: var(--v2-accent-soft, rgba(103, 137, 90, 0.11));
    color: var(--v2-accent-ink, #4E6F42);
  }

  &:disabled {
    opacity: 0.55;
    cursor: wait;
  }
}
</style>
