<template>
  <div
    ref="rootRef"
    class="v2-select"
    :class="{ 'is-open': open, 'is-disabled': disabled }"
  >
    <button
      :id="triggerId"
      ref="triggerRef"
      type="button"
      class="v2-select__trigger"
      :disabled="disabled"
      aria-haspopup="listbox"
      :aria-label="ariaLabel || undefined"
      :aria-expanded="open"
      :aria-controls="menuId"
      :aria-activedescendant="open && activeIndex >= 0 ? optionId(activeIndex) : undefined"
      @click="toggle"
      @keydown="onKeydown"
    >
      <span class="v2-select__value" :class="{ 'is-placeholder': !selectedOption }">
        {{ selectedOption?.label ?? placeholder }}
      </span>
      <span class="v2-select__chevron" aria-hidden="true">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="m3.5 6 4.5 4.5L12.5 6" />
        </svg>
      </span>
    </button>

    <Teleport to="body">
      <Transition name="v2-select-pop">
        <div
          v-if="open"
          :id="menuId"
          ref="menuRef"
          class="v2-select-menu"
          :style="menuStyle"
          role="listbox"
          :aria-labelledby="triggerId"
          @mousedown.prevent
        >
          <button
            v-for="(option, index) in options"
            :id="optionId(index)"
            :key="`${typeof option.value}:${String(option.value)}`"
            type="button"
            class="v2-select-option"
            :class="{
              'is-selected': isSelected(option.value),
              'is-active': index === activeIndex,
            }"
            role="option"
            :aria-selected="isSelected(option.value)"
            :aria-disabled="option.disabled ? 'true' : undefined"
            :disabled="option.disabled"
            @mouseenter="setActive(index)"
            @click="choose(option)"
          >
            <span class="v2-select-option__copy">
              <span class="v2-select-option__label">{{ option.label }}</span>
              <small v-if="option.description">{{ option.description }}</small>
            </span>
            <svg
              v-if="isSelected(option.value)"
              class="v2-select-option__check"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m3 8.3 3.1 3.1L13 4.8" />
            </svg>
          </button>
          <p v-if="!options.length" class="v2-select-menu__empty">暂无可选项</p>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import type { CSSProperties } from 'vue'

interface V2SelectOption {
  label: string
  value: string | number
  description?: string
  disabled?: boolean
}

const props = withDefaults(defineProps<{
  modelValue?: string | number | null
  options: readonly V2SelectOption[]
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
  modelModifiers?: { number?: boolean }
}>(), {
  modelValue: '',
  options: () => [],
  placeholder: '请选择',
  ariaLabel: '',
  disabled: false,
  modelModifiers: () => ({}),
})

const emit = defineEmits<{
  'update:modelValue': [value: string | number]
  change: [value: string | number, option: V2SelectOption]
}>()

const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
const triggerId = `v2-select-trigger-${uid}`
const menuId = `v2-select-menu-${uid}`
const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const menuRef = ref<HTMLElement | null>(null)
const open = ref(false)
const activeIndex = ref(-1)
const menuStyle = reactive<CSSProperties>({
  position: 'fixed',
  left: '8px',
  top: '8px',
  width: '160px',
  maxHeight: '320px',
  zIndex: 10050,
})
let typeBuffer = ''
let typeTimer: ReturnType<typeof setTimeout> | null = null

const selectedOption = computed(() => props.options.find(option => sameValue(option.value, props.modelValue)) ?? null)

function sameValue(left: string | number | null | undefined, right: string | number | null | undefined) {
  return left === right || String(left ?? '') === String(right ?? '')
}

function isSelected(value: string | number) {
  return sameValue(value, props.modelValue)
}

function optionId(index: number) {
  return `v2-select-option-${uid}-${index}`
}

function enabledIndexes() {
  const indexes: number[] = []
  props.options.forEach((option, index) => {
    if (!option.disabled) indexes.push(index)
  })
  return indexes
}

function setActive(index: number) {
  if (index < 0 || index >= props.options.length || props.options[index]?.disabled) return
  activeIndex.value = index
}

function moveActive(direction: 1 | -1) {
  const indexes = enabledIndexes()
  if (!indexes.length) {
    activeIndex.value = -1
    return
  }
  const current = indexes.indexOf(activeIndex.value)
  const next = current < 0
    ? (direction > 0 ? 0 : indexes.length - 1)
    : (current + direction + indexes.length) % indexes.length
  activeIndex.value = indexes[next]!
  scrollActiveIntoView()
}

function scrollActiveIntoView() {
  nextTick(() => {
    const option = document.getElementById(optionId(activeIndex.value))
    option?.scrollIntoView({ block: 'nearest' })
  })
}

function updatePosition() {
  const trigger = triggerRef.value
  const menu = menuRef.value
  if (!trigger || !menu) return
  const rect = trigger.getBoundingClientRect()
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const gap = 6
  const edge = 8
  const width = Math.min(Math.max(rect.width, 156), viewportWidth - edge * 2)
  const maxHeight = Math.min(320, Math.max(120, viewportHeight - edge * 2))
  const estimatedHeight = Math.min(menu.scrollHeight || maxHeight, maxHeight)
  const spaceBelow = viewportHeight - rect.bottom - gap - edge
  const spaceAbove = rect.top - gap - edge
  const openAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow
  const availableHeight = Math.max(96, Math.min(maxHeight, openAbove ? spaceAbove : spaceBelow))
  const left = Math.min(Math.max(edge, rect.left), Math.max(edge, viewportWidth - width - edge))
  const top = openAbove
    ? Math.max(edge, rect.top - gap - Math.min(estimatedHeight, availableHeight))
    : Math.min(viewportHeight - edge - Math.min(estimatedHeight, availableHeight), rect.bottom + gap)

  menuStyle.left = `${Math.round(left)}px`
  menuStyle.top = `${Math.max(edge, top)}px`
  menuStyle.width = `${Math.round(width)}px`
  menuStyle.maxHeight = `${Math.round(availableHeight)}px`
}

function bindViewportListeners() {
  window.addEventListener('resize', updatePosition)
  window.addEventListener('scroll', updatePosition, true)
  document.addEventListener('pointerdown', onOutsidePointerDown, true)
}

function unbindViewportListeners() {
  window.removeEventListener('resize', updatePosition)
  window.removeEventListener('scroll', updatePosition, true)
  document.removeEventListener('pointerdown', onOutsidePointerDown, true)
}

function onOutsidePointerDown(event: PointerEvent) {
  const target = event.target as Node | null
  if (!target) return
  if (rootRef.value?.contains(target) || menuRef.value?.contains(target)) return
  close()
}

function openMenu() {
  if (props.disabled || open.value) return
  const selected = props.options.findIndex(option => !option.disabled && isSelected(option.value))
  activeIndex.value = selected >= 0 ? selected : (enabledIndexes()[0] ?? -1)
  open.value = true
  bindViewportListeners()
  nextTick(() => {
    updatePosition()
    scrollActiveIntoView()
  })
}

function close(restoreFocus = false) {
  if (!open.value) return
  open.value = false
  unbindViewportListeners()
  if (restoreFocus) nextTick(() => triggerRef.value?.focus())
}

function toggle() {
  if (open.value) close()
  else openMenu()
}

function choose(option: V2SelectOption) {
  if (option.disabled) return
  const value = props.modelModifiers.number && typeof option.value === 'string' && option.value !== ''
    && Number.isFinite(Number(option.value)) ? Number(option.value) : option.value
  emit('update:modelValue', value)
  emit('change', value, option)
  close(true)
}

function typeahead(key: string) {
  if (key.length !== 1 || key === ' ') return
  typeBuffer += key.toLocaleLowerCase()
  if (typeTimer) clearTimeout(typeTimer)
  typeTimer = setTimeout(() => { typeBuffer = ''; typeTimer = null }, 600)
  const indexes = enabledIndexes()
  if (!indexes.length) return
  const start = Math.max(0, indexes.indexOf(activeIndex.value))
  const ordered = [...indexes.slice(start + 1), ...indexes.slice(0, start + 1)]
  const match = ordered.find(index => props.options[index]?.label.toLocaleLowerCase().startsWith(typeBuffer))
  if (match !== undefined) {
    activeIndex.value = match
    if (open.value) scrollActiveIntoView()
  }
}

function onKeydown(event: KeyboardEvent) {
  if (props.disabled) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!open.value) {
      openMenu()
      return
    }
    moveActive(event.key === 'ArrowDown' ? 1 : -1)
  } else if (event.key === 'Home' && open.value) {
    event.preventDefault()
    activeIndex.value = enabledIndexes()[0] ?? -1
    scrollActiveIntoView()
  } else if (event.key === 'End' && open.value) {
    event.preventDefault()
    const indexes = enabledIndexes()
    activeIndex.value = indexes[indexes.length - 1] ?? -1
    scrollActiveIntoView()
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    if (!open.value) openMenu()
    else if (activeIndex.value >= 0) {
      const option = props.options[activeIndex.value]
      if (option) choose(option)
    }
  } else if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    event.stopPropagation()
    close(true)
  } else if (event.key === 'Tab') {
    close()
  } else {
    typeahead(event.key)
  }
}

watch(() => props.modelValue, () => {
  if (!open.value) return
  const selected = props.options.findIndex(option => !option.disabled && isSelected(option.value))
  if (selected >= 0) activeIndex.value = selected
})
watch(() => props.disabled, value => { if (value) close() })

onBeforeUnmount(() => {
  unbindViewportListeners()
  if (typeTimer) clearTimeout(typeTimer)
})
</script>

<style scoped lang="scss">
.v2-select {
  position: relative;
  width: 100%;
  min-width: 0;
}

.v2-select__trigger {
  width: 100%;
  height: var(--v2-select-height, 38px);
  min-width: 0;
  padding: 0 34px 0 var(--v2-select-padding-x, 12px);
  border: 1px solid var(--v2-select-border, var(--v2-line-strong, rgba(0, 0, 0, 0.08)));
  border-radius: var(--v2-select-radius, 10px);
  background: var(--v2-select-bg, var(--v2-bg-canvas, #fff));
  color: var(--v2-select-ink, var(--v2-ink-1, #1c1c1b));
  display: flex;
  align-items: center;
  gap: 8px;
  font: inherit;
  font-size: var(--v2-select-font-size, 12.5px);
  line-height: 1;
  text-align: left;
  cursor: pointer;
  outline: none;
  transition: border-color 130ms ease, box-shadow 130ms ease, background-color 130ms ease;

  &:hover:not(:disabled) {
    border-color: var(--v2-select-border-hover, var(--v2-line-strong, rgba(0, 0, 0, 0.14)));
  }

  &:focus-visible,
  .v2-select.is-open & {
    border-color: var(--v2-select-focus, var(--v2-accent, #67895a));
    box-shadow: 0 0 0 3px var(--v2-select-focus-ring, rgba(103, 137, 90, 0.14));
  }

  &:disabled {
    opacity: 0.52;
    cursor: not-allowed;
  }
}

.v2-select__value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &.is-placeholder { color: var(--v2-select-placeholder, var(--v2-ink-3, #8e8e89)); }
}

.v2-select__chevron {
  position: absolute;
  right: var(--v2-select-icon-right, 11px);
  top: 50%;
  width: 15px;
  height: 15px;
  transform: translateY(-50%);
  color: var(--v2-select-icon, var(--v2-ink-3, #8e8e89));
  pointer-events: none;
  transition: transform 160ms ease;

  svg { display: block; width: 100%; height: 100%; }
}

.v2-select.is-open .v2-select__chevron { transform: translateY(-50%) rotate(180deg); }

.v2-select-menu {
  position: fixed;
  z-index: 10050;
  min-width: 156px;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 6px;
  border: 1px solid rgba(0, 0, 0, 0.065);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.98);
  color: #1c1c1b;
  box-shadow: 0 14px 36px rgba(21, 23, 20, 0.14), 0 2px 8px rgba(21, 23, 20, 0.06);
  backdrop-filter: blur(18px);
  transform-origin: top center;
  scrollbar-width: thin;
}

.v2-select-menu__empty {
  margin: 0;
  padding: 16px 10px;
  color: #8e8e89;
  font-size: 12.5px;
  text-align: center;
}

.v2-select-option {
  width: 100%;
  min-height: 38px;
  padding: 7px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font: inherit;
  text-align: left;
  cursor: pointer;
  outline: none;

  &.is-active { background: rgba(0, 0, 0, 0.045); }
  &.is-selected { color: #4e6f42; }
  &:disabled { opacity: 0.42; cursor: not-allowed; }
}

.v2-select-option__copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;

  small { color: #8e8e89; font-size: 11px; }
}

.v2-select-option__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 520;
}

.v2-select-option__check {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  color: #67895a;
}

:global(.dark-mode) .v2-select-menu {
  border-color: rgba(255, 255, 255, 0.09);
  background: rgba(31, 31, 31, 0.98);
  color: #ececec;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.24);
}

:global(.dark-mode) .v2-select-option.is-active { background: rgba(255, 255, 255, 0.07); }
:global(.dark-mode) .v2-select-option.is-selected { color: #a5c999; }
:global(.dark-mode) .v2-select-option__check { color: #8eb97f; }
:global(.dark-mode) .v2-select-menu__empty,
:global(.dark-mode) .v2-select-option__copy small { color: #8f8f8a; }

.v2-select-pop-enter-active,
.v2-select-pop-leave-active { transition: opacity 120ms ease, transform 120ms ease; }
.v2-select-pop-enter-from,
.v2-select-pop-leave-to { opacity: 0; transform: translateY(-4px) scale(0.985); }
</style>
