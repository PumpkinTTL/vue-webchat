<template>
  <section class="members-panel">
    <header class="panel-head">
      <div class="panel-head__text">
        <h1>成员</h1>
        <p>{{ hasRoom ? (roomName || '当前房间') + ' · ' + members.length + ' 人在线' : '尚未进入房间' }}</p>
      </div>
    </header>

    <div class="panel-body">
      <div v-if="!hasRoom" class="panel-empty">
        <div class="panel-empty__icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
            <path d="M9 11a4 4 0 100-8 4 4 0 000 8z" />
          </svg>
        </div>
        <h2>先进入一个房间</h2>
        <p>进入房间后可以在这里看到成员，并直接发起语音通话。</p>
      </div>

      <div v-else-if="members.length === 0" class="panel-empty">
        <div class="panel-empty__icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round">
            <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
            <path d="M9 11a4 4 0 100-8 4 4 0 000 8z" />
          </svg>
        </div>
        <h2>暂无其他成员在线</h2>
        <p>等对方进入当前房间后，就可以直接呼叫。</p>
      </div>

      <div v-else class="member-list">
        <article v-for="member in members" :key="member.user_id" class="member-row">
          <div class="member-avatar">
            <img v-if="avatarOf(member)" :src="avatarOf(member)" :alt="member.nick_name" @error="markAvatarFailed(member.user_id)" />
            <span v-else>{{ member.nick_name?.slice(0, 1) || 'U' }}</span>
            <i class="member-online" aria-hidden="true" />
          </div>
          <div class="member-info">
            <strong>{{ member.nick_name }}</strong>
            <span>ID {{ member.user_id }}</span>
          </div>
          <button
            type="button"
            class="member-call"
            :disabled="!canCall"
            :title="canCall ? '发起语音通话' : '连接尚未就绪'"
            @click="emit('call', member)"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linecap="round" stroke-linejoin="round">
              <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" />
            </svg>
            <span>呼叫</span>
          </button>
        </article>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { reactive } from 'vue'

interface Member {
  user_id: number
  nick_name: string
  avatar?: string
}

withDefaults(
  defineProps<{
    members?: Member[]
    roomName?: string
    hasRoom?: boolean
    canCall?: boolean
  }>(),
  {
    members: () => [],
    roomName: '',
    hasRoom: false,
    canCall: false
  }
)

const emit = defineEmits<{
  call: [member: Member]
}>()

const failedAvatars = reactive(new Set<number>())
const serverUrl = import.meta.env.VITE_SERVER_URL || ''

const markAvatarFailed = (userId: number) => failedAvatars.add(userId)

const avatarOf = (member: Member) => {
  if (!member.avatar || failedAvatars.has(member.user_id)) return ''
  if (/^https?:\/\//.test(member.avatar) || member.avatar.startsWith('blob:')) return member.avatar
  return serverUrl + member.avatar
}
</script>

<style scoped lang="scss">
@import '@/styles/variables.scss';

.members-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: $bg-color-elevated;
}

.panel-head {
  flex-shrink: 0;
  padding: $spacing-md $spacing-md 12px;
  border-bottom: 1px solid $border-light;
}

.panel-head__text {
  min-width: 0;

  h1 {
    margin: 0;
    font-family: $font-family-heading;
    font-size: $font-size-xl;
    font-weight: 600;
    color: $text-primary;
    line-height: 1.2;
  }

  p {
    margin: 4px 0 0;
    font-size: $font-size-xs;
    color: $text-tertiary;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.panel-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: $spacing-md;
}

.member-list {
  display: flex;
  flex-direction: column;
  gap: $spacing-sm;
  max-width: $app-content-max;
  margin: 0 auto;
}

.member-row {
  display: flex;
  align-items: center;
  gap: $spacing-md;
  min-height: $list-row-height;
  padding: 0 $spacing-md;
  border: 1px solid $border-base;
  border-radius: $border-radius-lg;
  background: $bg-color-elevated;
  transition: border-color $transition-fast, box-shadow $transition-fast;

  &:hover {
    border-color: $border-base;
    box-shadow: $box-shadow-sm;
  }
}

.member-avatar {
  position: relative;
  width: $avatar-size-md;
  height: $avatar-size-md;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: $bg-color-page;
  color: $text-secondary;
  font-size: $font-size-base;
  font-weight: 600;
  overflow: visible;

  img {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
  }
}

.member-online {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 10px;
  height: 10px;
  border: 2px solid $bg-color-elevated;
  border-radius: 50%;
  background: $success-color;
}

.member-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;

  strong {
    font-size: $font-size-base;
    font-weight: 500;
    color: $text-primary;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  span {
    font-size: $font-size-xs;
    color: $text-tertiary;
    font-variant-numeric: tabular-nums;
  }
}

.member-call {
  flex-shrink: 0;
  height: $control-height-md;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0 12px;
  border: 1px solid rgba($primary-color, 0.25);
  border-radius: $border-radius-round;
  background: rgba($primary-color, 0.07);
  color: $primary-color;
  font-size: $font-size-xs;
  font-weight: 500;
  cursor: pointer;
  transition: background-color $transition-fast, border-color $transition-fast;

  svg {
    width: $icon-inline;
    height: $icon-inline;
  }

  &:hover:not(:disabled) {
    border-color: rgba($primary-color, 0.45);
    background: rgba($primary-color, 0.12);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.panel-empty {
  min-height: 60vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: $spacing-xl $spacing-lg;

  &__icon {
    width: $avatar-size-lg;
    height: $avatar-size-lg;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: $bg-color-page;
    color: $text-tertiary;

    svg {
      width: $icon-empty;
      height: $icon-empty;
    }
  }

  h2 {
    margin: $spacing-md 0 $spacing-xs;
    font-size: $font-size-lg;
    font-weight: 600;
    color: $text-primary;
  }

  p {
    margin: 0;
    max-width: 320px;
    font-size: $font-size-sm;
    line-height: 1.6;
    color: $text-tertiary;
  }
}

.dark-mode .members-panel {
  background: $bg-color-elevated-dark;
}

.dark-mode .panel-head {
  border-color: $border-light-dark;

  h1 {
    color: $text-primary-dark;
  }

  p {
    color: $text-tertiary-dark;
  }
}

.dark-mode .member-row {
  border-color: $border-base-dark;
  background: $bg-color-elevated-dark;
}

.dark-mode .member-avatar {
  background: $bg-color-page-dark;
  color: $text-secondary-dark;
}

.dark-mode .member-online {
  border-color: $bg-color-elevated-dark;
}

.dark-mode .member-info {
  strong {
    color: $text-primary-dark;
  }

  span {
    color: $text-tertiary-dark;
  }
}

.dark-mode .panel-empty {
  &__icon {
    background: $bg-color-page-dark;
    color: $text-tertiary-dark;
  }

  h2 {
    color: $text-primary-dark;
  }

  p {
    color: $text-tertiary-dark;
  }
}
</style>
