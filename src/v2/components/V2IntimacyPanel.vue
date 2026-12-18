<template>
  <Transition name="v2-intimacy-slide" :duration="{ enter: 280, leave: 240 }">
    <div
      v-if="visible"
      class="v2-int-layer"
      :style="rootStyle"
      @click.self="emit('close')"
    >
      <aside class="v2-int-panel" role="dialog" aria-modal="true" aria-label="亲密关系">
        <span class="v2-int-grabber" aria-hidden="true" />

        <header class="v2-int-head">
          <div class="v2-int-head__title">
            <span class="v2-int-head__dot" :class="{ 'is-live': isBothOnline || interaction.active }" />
            <h3>亲密关系</h3>
          </div>
          <button type="button" class="v2-int-close" aria-label="关闭亲密面板" @click="emit('close')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </header>

        <div ref="bodyRef" class="v2-int-body">
          <!-- 非亲密房间说明态 -->
          <template v-if="!isPrivateRoom">
            <section class="v2-int-stage v2-int-stage--empty v2-stagger" style="--stagger: 0">
              <div class="v2-int-not-private-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 21s-7-4.5-9.3-8.6C.8 9.1 2.4 5 6.3 5c2.1 0 3.7 1.1 4.7 2.6C12 6.1 13.6 5 15.7 5c3.9 0 5.5 4.1 3.6 7.4C17 16.5 12 21 12 21z" />
                </svg>
              </div>
              <h4 class="v2-int-empty-title">当前不是亲密房间</h4>
              <p class="v2-int-desc">
                <template v-if="isOwner && totalUsers <= 2">
                  作为房间创建者，开启亲密房间后（满 2 人）即可解锁亲密等级、双人在线流光与双人笔记。
                </template>
                <template v-else-if="isOwner && totalUsers > 2">
                  当前房间成员超过 2 人，无法设为亲密房间；仅限 2 人以内的房间可由创建者开启。
                </template>
                <template v-else>
                  亲密关系、羁绊等级与双方在线流光仅在双人亲密房间开启，可由房间创建者在房间信息中设置。
                </template>
              </p>
              <button
                v-if="isOwner && totalUsers <= 2"
                type="button"
                class="v2-int-enable-btn"
                @click="emit('toggle-private')"
              >
                设为亲密房间
              </button>
            </section>
          </template>

          <template v-else-if="intimacyInfo">
            <!-- 1. 灵动柔光双人羁绊舞台 -->
            <section class="v2-int-stage v2-stagger" style="--stagger: 0">
              <!-- 纸感水彩呼吸光晕（极柔和，无生硬霓虹） -->
              <div class="v2-int-aura" aria-hidden="true">
                <i class="v2-int-aura__blob is-a" />
                <i class="v2-int-aura__blob is-b" />
              </div>

              <div class="v2-int-duo">
                <div class="v2-int-person">
                  <div class="v2-int-av-ring" :class="{ 'is-live': isBothOnline || interaction.active }">
                    <V2Avatar
                      :src="currentUserAvatar"
                      :name="currentUser?.nick_name || '我'"
                      :size="48"
                      :radius="16"
                      tone="warm"
                    />
                  </div>
                  <span>{{ currentUser?.nick_name || '我' }}</span>
                </div>

                <!-- 动态丝线连结 + 可点击心跳微粒子按钮 -->
                <div class="v2-int-link-zone">
                  <svg class="v2-int-silk" viewBox="0 0 96 28" fill="none" aria-hidden="true">
                    <path
                      class="v2-int-silk__base"
                      d="M4 14 C 24 6, 36 6, 48 14 C 60 22, 72 22, 92 14"
                      stroke-width="1.4"
                      stroke-linecap="round"
                    />
                    <path
                      class="v2-int-silk__flow"
                      :class="{ 'is-live': isBothOnline || interaction.active }"
                      d="M4 14 C 24 6, 36 6, 48 14 C 60 22, 72 22, 92 14"
                      stroke-width="1.6"
                      stroke-linecap="round"
                    />
                  </svg>

                  <button
                    type="button"
                    class="v2-int-bond"
                    :class="{
                      'is-live': isBothOnline || interaction.active,
                      'is-bursting': burstActive
                    }"
                    title="轻点传递心动"
                    aria-label="轻点传递心动"
                    @click="triggerHeartBurst"
                  >
                    <span v-if="isBothOnline || interaction.active" class="v2-int-bond__ring is-r1" aria-hidden="true" />
                    <span v-if="isBothOnline || interaction.active" class="v2-int-bond__ring is-r2" aria-hidden="true" />

                    <!-- 点击绽放微光粒子 -->
                    <span
                      v-if="burstActive"
                      :key="`ring-${burstKey}`"
                      class="v2-int-burst-ring"
                      aria-hidden="true"
                    />
                    <template v-if="burstActive">
                      <span
                        v-for="idx in 8"
                        :key="`mote-${idx}-${burstKey}`"
                        class="v2-int-mote"
                        :class="`m-${idx}`"
                        aria-hidden="true"
                      />
                    </template>

                    <svg class="v2-int-heart-svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M12 21s-7-4.5-9.3-8.6C.8 9.1 2.4 5 6.3 5c2.1 0 3.7 1.1 4.7 2.6C12 6.1 13.6 5 15.7 5c3.9 0 5.5 4.1 3.6 7.4C17 16.5 12 21 12 21z" />
                    </svg>
                  </button>
                </div>

                <div class="v2-int-person">
                  <div class="v2-int-av-ring" :class="{ 'is-live': isBothOnline || interaction.active }">
                    <V2Avatar
                      :src="partnerAvatar"
                      :name="partnerName"
                      :size="48"
                      :radius="16"
                      tone="rose"
                    />
                  </div>
                  <span>{{ partnerName }}</span>
                </div>
              </div>

              <!-- 流光等级称号 + 柔和胶囊徽章 -->
              <div class="v2-int-level">
                <h4 class="v2-int-level__name">{{ intimacyInfo.level_name }}</h4>
                <span class="v2-int-lv-pill tabular">Lv.{{ intimacyInfo.current_level }}</span>
              </div>

              <p v-if="currentLevelDesc" class="v2-int-desc">{{ currentLevelDesc }}</p>

              <div v-if="isBothOnline" class="v2-int-online-chip">
                <i />
                <span>此刻双方同时在线</span>
              </div>
            </section>

            <!-- 2. 同屏互动实时进度（双方在线互动触发时呈现） -->
            <Transition name="v2-int-fade">
              <section v-if="interaction.active" class="v2-int-live-card v2-stagger" style="--stagger: 1">
                <div class="v2-int-live-top">
                  <span class="v2-int-live-title">
                    <i class="v2-live-dot" />
                    同屏互动升温中
                  </span>
                  <span class="v2-int-live-time tabular">
                    {{ interaction.canCollect ? '已相遇' : `${Math.floor(interaction.timeLeft)}s` }}
                  </span>
                </div>

                <div class="v2-int-meet-track">
                  <div class="v2-int-meet-bar">
                    <span class="v2-int-meet-fill is-left" :style="{ width: `${interactionProgress / 2}%` }">
                      <i class="v2-sheen" />
                    </span>
                    <span class="v2-int-meet-fill is-right" :style="{ width: `${interactionProgress / 2}%` }">
                      <i class="v2-sheen" />
                    </span>
                  </div>
                  <span class="v2-int-meet-heart" :class="{ 'is-done': interaction.canCollect }" aria-hidden="true">
                    <span v-if="interaction.canCollect" class="v2-meet-ripple" />
                    <svg viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 21s-7-4.5-9.3-8.6C.8 9.1 2.4 5 6.3 5c2.1 0 3.7 1.1 4.7 2.6C12 6.1 13.6 5 15.7 5c3.9 0 5.5 4.1 3.6 7.4C17 16.5 12 21 12 21z" />
                    </svg>
                  </span>
                </div>

                <div class="v2-int-live-msg-wrap">
                  <Transition name="v2-msg-swap" mode="out-in">
                    <p :key="currentLoveMessage" class="v2-int-live-msg">{{ currentLoveMessage }}</p>
                  </Transition>
                </div>
              </section>
            </Transition>

            <!-- 3. 灵动成长进度与缓动数据卡 -->
            <div class="v2-int-group v2-stagger" style="--stagger: 1">
              <div class="v2-int-label">
                <span>成长记录</span>
                <em v-if="!isMaxLevel && expRemaining > 0" class="tabular">距升级还差 {{ expRemaining }} 经验</em>
                <em v-else-if="isMaxLevel">已达最高境界</em>
              </div>
              <section class="v2-int-card v2-int-progress-card">
                <div class="v2-int-prog-head">
                  <span>升级进度</span>
                  <strong class="tabular">{{ animatedPercent }}%</strong>
                </div>

                <div class="v2-int-bar">
                  <span
                    class="v2-int-bar__fill"
                    :class="{ 'is-zero': progressPercent === 0 }"
                    :style="{ width: `${barFillPercent}%` }"
                  >
                    <i class="v2-sheen" />
                    <em class="v2-bar-tip" />
                  </span>
                </div>

                <div class="v2-int-stats">
                  <div class="v2-int-stat">
                    <span class="v2-int-stat__label">当前经验</span>
                    <strong class="v2-int-stat__val tabular">
                      {{ animatedExp }}
                      <em>/ {{ isMaxLevel ? 'MAX' : intimacyInfo.next_level_exp }}</em>
                    </strong>
                  </div>
                  <span class="v2-int-stat__sep" aria-hidden="true" />
                  <div class="v2-int-stat">
                    <span class="v2-int-stat__label">共同聊过</span>
                    <strong class="v2-int-stat__val tabular">
                      {{ animatedMessages }}
                      <em>条消息</em>
                    </strong>
                  </div>
                </div>
              </section>
            </div>

            <!-- 4. 丝滑手风琴等级时间轴 -->
            <div v-if="sortedLevels.length > 0" class="v2-int-group v2-stagger" style="--stagger: 2">
              <div class="v2-int-label"><span>等级阶梯</span></div>
              <section class="v2-int-card">
                <button
                  type="button"
                  class="v2-int-row is-btn"
                  :aria-expanded="levelsExpanded"
                  @click="levelsExpanded = !levelsExpanded"
                >
                  <span class="v2-int-ic" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M12 20V10M18 20V4M6 20v-4" />
                    </svg>
                  </span>
                  <span class="v2-int-row__label">
                    {{ nextLevelConfig ? `下一级 · ${nextLevelConfig.name}` : '已解锁全部亲密等级' }}
                  </span>
                  <span class="v2-int-val tabular">
                    Lv.{{ intimacyInfo.current_level }}/{{ sortedLevels.length }}
                    <svg
                      class="v2-int-chev"
                      :class="{ 'is-open': levelsExpanded }"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.9"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </span>
                </button>

                <!-- 丝滑 CSS Grid-row 高度过渡手风琴 -->
                <div class="v2-int-accordion" :class="{ 'is-open': levelsExpanded }">
                  <div class="v2-int-accordion__inner">
                    <div class="v2-int-ladder">
                      <div
                        v-for="(lv, idx) in sortedLevels"
                        :key="lv.level"
                        class="v2-int-step"
                        :class="{
                          'is-reached': lv.level <= intimacyInfo.current_level,
                          'is-current': lv.level === intimacyInfo.current_level
                        }"
                        :style="{
                          '--step-color': lv.color || levelColor,
                          '--step-delay': `${idx * 24}ms`
                        }"
                      >
                        <span class="v2-int-step__rail" aria-hidden="true">
                          <span class="v2-int-step__dot" />
                        </span>
                        <span class="v2-int-step__name">
                          <em class="tabular">Lv.{{ lv.level }}</em>
                          {{ lv.name }}
                        </span>
                        <span v-if="lv.level === intimacyInfo.current_level" class="v2-int-step__now">当前</span>
                        <span v-else class="v2-int-step__exp tabular">{{ lv.required_exp }} 经验</span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            <!-- 5. 弹性触感提醒设置 -->
            <div class="v2-int-group v2-stagger" style="--stagger: 3">
              <div class="v2-int-label"><span>提醒设置</span></div>
              <section class="v2-int-card">
                <div class="v2-int-row">
                  <span class="v2-int-ic" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                  </span>
                  <span class="v2-int-row__label">经验增加提示</span>
                  <button
                    type="button"
                    class="v2-switch"
                    :class="{ 'is-on': showExpToast }"
                    role="switch"
                    :aria-checked="showExpToast"
                    aria-label="切换经验增加提示"
                    @click="toggleExpToast"
                  >
                    <span />
                  </button>
                </div>

                <div class="v2-int-row">
                  <span class="v2-int-ic is-rose" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 21s-7-4.5-9.3-8.6C.8 9.1 2.4 5 6.3 5c2.1 0 3.7 1.1 4.7 2.6C12 6.1 13.6 5 15.7 5c3.9 0 5.5 4.1 3.6 7.4C17 16.5 12 21 12 21z" />
                    </svg>
                  </span>
                  <span class="v2-int-row__label">羁绊上线提醒</span>
                  <button
                    type="button"
                    class="v2-switch"
                    :class="{ 'is-on': showBondEffect }"
                    role="switch"
                    :aria-checked="showBondEffect"
                    aria-label="切换羁绊上线提醒"
                    @click="toggleBondEffect"
                  >
                    <span />
                  </button>
                </div>
              </section>
            </div>
          </template>

          <!-- 等待另一位成员加入（带灵动虚线双人占位与一键复制 ID） -->
          <template v-else-if="totalUsers !== 2">
            <section class="v2-int-stage v2-int-stage--empty v2-stagger" style="--stagger: 0">
              <div class="v2-int-aura" aria-hidden="true">
                <i class="v2-int-aura__blob is-a" />
              </div>

              <div class="v2-int-duo">
                <div class="v2-int-person">
                  <V2Avatar
                    :src="currentUserAvatar"
                    :name="currentUser?.nick_name || '我'"
                    :size="46"
                    :radius="15"
                    tone="warm"
                  />
                  <span>{{ currentUser?.nick_name || '我' }}</span>
                </div>

                <div class="v2-int-link-zone">
                  <svg class="v2-int-silk" viewBox="0 0 96 28" fill="none" aria-hidden="true">
                    <path
                      class="v2-int-silk__base"
                      d="M4 14 C 24 6, 36 6, 48 14 C 60 22, 72 22, 92 14"
                      stroke-width="1.4"
                      stroke-dasharray="3 4"
                      stroke-linecap="round"
                    />
                  </svg>
                  <span class="v2-int-bond is-waiting" aria-hidden="true">
                    <svg class="v2-int-heart-svg" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 21s-7-4.5-9.3-8.6C.8 9.1 2.4 5 6.3 5c2.1 0 3.7 1.1 4.7 2.6C12 6.1 13.6 5 15.7 5c3.9 0 5.5 4.1 3.6 7.4C17 16.5 12 21 12 21z" />
                    </svg>
                  </span>
                </div>

                <div class="v2-int-person">
                  <span class="v2-int-ghost-av" aria-hidden="true">?</span>
                  <span>{{ totalUsers < 2 ? '待加入' : '多于 2 人' }}</span>
                </div>
              </div>

              <h4 class="v2-int-empty-title">
                {{ totalUsers < 2 ? '等待另一位成员加入' : '仅双人私密房开启' }}
              </h4>
              <p class="v2-int-desc">
                {{
                  totalUsers < 2
                    ? '私密房间满 2 人后，将自动点亮你们的亲密成长与双人流光。'
                    : '当前房间成员超过 2 人，暂不统计双人亲密度。'
                }}
              </p>

              <button
                v-if="totalUsers < 2 && roomId"
                type="button"
                class="v2-int-copy-btn tabular"
                @click="copyRoomId"
              >
                <span>复制房间 ID · {{ roomId }}</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="9" y="9" width="13" height="13" rx="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              </button>
            </section>

            <div class="v2-int-group v2-stagger" style="--stagger: 1">
              <div class="v2-int-label"><span>提醒设置</span></div>
              <section class="v2-int-card">
                <div class="v2-int-row">
                  <span class="v2-int-ic" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                  </span>
                  <span class="v2-int-row__label">经验增加提示</span>
                  <button
                    type="button"
                    class="v2-switch"
                    :class="{ 'is-on': showExpToast }"
                    role="switch"
                    :aria-checked="showExpToast"
                    aria-label="切换经验增加提示"
                    @click="toggleExpToast"
                  >
                    <span />
                  </button>
                </div>

                <div class="v2-int-row">
                  <span class="v2-int-ic is-rose" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 21s-7-4.5-9.3-8.6C.8 9.1 2.4 5 6.3 5c2.1 0 3.7 1.1 4.7 2.6C12 6.1 13.6 5 15.7 5c3.9 0 5.5 4.1 3.6 7.4C17 16.5 12 21 12 21z" />
                    </svg>
                  </span>
                  <span class="v2-int-row__label">羁绊上线提醒</span>
                  <button
                    type="button"
                    class="v2-switch"
                    :class="{ 'is-on': showBondEffect }"
                    role="switch"
                    :aria-checked="showBondEffect"
                    aria-label="切换羁绊上线提醒"
                    @click="toggleBondEffect"
                  >
                    <span />
                  </button>
                </div>
              </section>
            </div>
          </template>

          <div v-else class="v2-int-loading">
            <span class="v2-int-spinner" />
            <span>正在加载亲密度…</span>
          </div>
        </div>
      </aside>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { IntimacyInfo, IntimacyLevel, InteractionState } from '@/types/intimacy'
import V2Avatar from './base/V2Avatar.vue'
import { v2Toast } from '@/v2/composables/useV2Feedback'

interface User {
  nick_name: string
  avatar?: string
}

const props = withDefaults(
  defineProps<{
    visible: boolean
    intimacyInfo: IntimacyInfo | null
    levels: IntimacyLevel[]
    interaction: InteractionState
    currentUser?: User | null
    partner?: {
      name: string
      avatar?: string
    }
    isBothOnline?: boolean
    isPrivateRoom?: boolean
    isOwner?: boolean
    totalUsers?: number
    roomId?: number | string
  }>(),
  {
    currentUser: null,
    partner: undefined,
    isBothOnline: false,
    isPrivateRoom: true,
    isOwner: false,
    totalUsers: 0,
    roomId: ''
  }
)

const emit = defineEmits<{
  close: []
  'toggle-exp-toast': [value: boolean]
  'toggle-bond-effect': [value: boolean]
  'toggle-private': []
}>()

const serverUrl = import.meta.env.VITE_SERVER_URL || ''
const bodyRef = ref<HTMLElement>()
const levelsExpanded = ref(false)

// 轻点爱心粒子绽放态
const burstActive = ref(false)
const burstKey = ref(0)
let burstTimer: ReturnType<typeof setTimeout> | null = null

const triggerHeartBurst = () => {
  burstKey.value += 1
  burstActive.value = true
  if (burstTimer) clearTimeout(burstTimer)
  burstTimer = setTimeout(() => {
    burstActive.value = false
  }, 760)
}

const showExpToast = ref(localStorage.getItem('intimacy_show_exp_toast') !== '0')
const showBondEffect = ref(localStorage.getItem('intimacy_show_bond_effect') !== '0')

const toggleExpToast = () => {
  showExpToast.value = !showExpToast.value
  emit('toggle-exp-toast', showExpToast.value)
}

const toggleBondEffect = () => {
  showBondEffect.value = !showBondEffect.value
  emit('toggle-bond-effect', showBondEffect.value)
}

const copyRoomId = async () => {
  if (!props.roomId) return
  try {
    await navigator.clipboard.writeText(String(props.roomId))
    v2Toast.success('已复制房间 ID')
  } catch {
    v2Toast.info(`房间 ID：${props.roomId}`)
  }
}

const resolveAvatar = (avatar?: string) => {
  if (!avatar) return ''
  if (/^https?:\/\//i.test(avatar)) return avatar
  return serverUrl + (avatar.startsWith('/') ? avatar : '/' + avatar)
}

const currentUserAvatar = computed(() => resolveAvatar(props.currentUser?.avatar))
const partnerAvatar = computed(() => resolveAvatar(props.partner?.avatar || props.intimacyInfo?.partner?.avatar))
const partnerName = computed(() => props.partner?.name || props.intimacyInfo?.partner?.nick_name || '对方')

const levelColor = computed(() => props.intimacyInfo?.level_color || '#B86B6B')

const rootStyle = computed(() => {
  const lv = Math.max(1, Number(props.intimacyInfo?.current_level) || 1)
  const color = levelColor.value
  return {
    '--lv-color': color,
    '--lv-light': `color-mix(in srgb, ${color} 56%, #ffffff)`,
    '--lv-flow-speed': `${Math.max(2.8, 6.2 - lv * 0.35)}s`
  }
})

const sortedLevels = computed(() => [...(props.levels || [])].sort((a, b) => a.level - b.level))

const currentLevelConfig = computed(() => {
  if (!props.intimacyInfo) return null
  return sortedLevels.value.find(l => l.level === props.intimacyInfo!.current_level) || null
})

const nextLevelConfig = computed(() => {
  if (!props.intimacyInfo) return null
  return sortedLevels.value.find(l => l.level === props.intimacyInfo!.current_level + 1) || null
})

const isMaxLevel = computed(() => {
  if (!props.intimacyInfo) return false
  if (sortedLevels.value.length > 0) return !nextLevelConfig.value
  return props.intimacyInfo.progress_percent >= 100
})

const currentLevelDesc = computed(() => currentLevelConfig.value?.description?.trim() || '')

const progressPercent = computed(() => {
  const val = Number(props.intimacyInfo?.progress_percent ?? 0)
  return Math.min(100, Math.max(0, Math.round(val)))
})

const expRemaining = computed(() => {
  if (!props.intimacyInfo || isMaxLevel.value) return 0
  return Math.max(0, Number(props.intimacyInfo.next_level_exp || 0) - Number(props.intimacyInfo.current_exp || 0))
})

// 丝滑数字缓动计数 + 进度条起跑动画
const animatedPercent = ref(0)
const animatedExp = ref(0)
const animatedMessages = ref(0)
const barFillPercent = ref(0)
let animFrameId: number | null = null

const runCountAnimation = () => {
  if (animFrameId !== null) cancelAnimationFrame(animFrameId)
  if (!props.intimacyInfo) return

  const targetPct = progressPercent.value
  const targetExp = Number(props.intimacyInfo.current_exp || 0)
  const targetMsg = Number(props.intimacyInfo.total_messages || 0)

  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (reduceMotion) {
    animatedPercent.value = targetPct
    animatedExp.value = targetExp
    animatedMessages.value = targetMsg
    barFillPercent.value = targetPct
    return
  }

  const startPct = animatedPercent.value
  const startExp = animatedExp.value
  const startMsg = animatedMessages.value
  const startTime = performance.now()
  const duration = 520

  barFillPercent.value = targetPct

  const step = (now: number) => {
    const t = Math.min(1, (now - startTime) / duration)
    // easeOutCubic 丝滑收尾
    const eased = 1 - Math.pow(1 - t, 3)
    animatedPercent.value = Math.round(startPct + (targetPct - startPct) * eased)
    animatedExp.value = Math.round(startExp + (targetExp - startExp) * eased)
    animatedMessages.value = Math.round(startMsg + (targetMsg - startMsg) * eased)
    if (t < 1) {
      animFrameId = requestAnimationFrame(step)
    } else {
      animFrameId = null
    }
  }

  animFrameId = requestAnimationFrame(step)
}

const interactionProgress = computed(() => {
  const elapsed = 60 - (props.interaction?.timeLeft ?? 60)
  return Math.min(100, Math.max(0, (elapsed / 60) * 100))
})

const loveMessages = [
  { range: [55, 60], text: '我们就要相遇了，还有 {time} 秒' },
  { range: [50, 54], text: '准备好拥抱了吗？还有 {time} 秒' },
  { range: [45, 49], text: '心跳加速中，{time} 秒后见' },
  { range: [40, 44], text: '期待与你的每一秒，还有 {time} 秒' },
  { range: [35, 39], text: '时光正好，{time} 秒后相遇' },
  { range: [30, 34], text: '想你的心情，{time} 秒后抵达' },
  { range: [25, 29], text: '倒计时 {time} 秒，默契升温中' },
  { range: [20, 24], text: '还有 {time} 秒，就能感受你的温度' },
  { range: [15, 19], text: '{time} 秒后，让爱升温' },
  { range: [10, 14], text: '马上就好，{time} 秒见' },
  { range: [5, 9], text: '快了快了，{time} 秒' },
  { range: [1, 4], text: '就差 {time} 秒啦' },
  { range: [0, 0], text: '相遇时刻到了' }
]

const currentLoveMessage = computed(() => {
  const time = Math.max(0, Math.floor(props.interaction?.timeLeft ?? 0))
  const hit = loveMessages.find(m => time >= m.range[0] && time <= m.range[1])
  return hit ? hit.text.replace('{time}', String(time)) : `${time} 秒`
})

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && props.visible) emit('close')
}

watch(
  () => props.visible,
  val => {
    if (val) {
      window.addEventListener('keydown', onKeydown)
      // 每次展开从 0 起跑进度与数字，呈现灵动展开感
      animatedPercent.value = 0
      animatedExp.value = 0
      animatedMessages.value = 0
      barFillPercent.value = 0
      nextTick(() => {
        if (bodyRef.value) bodyRef.value.scrollTop = 0
        requestAnimationFrame(runCountAnimation)
      })
    } else {
      window.removeEventListener('keydown', onKeydown)
    }
  },
  { immediate: true }
)

watch(
  () => [props.intimacyInfo?.current_exp, props.intimacyInfo?.total_messages, props.intimacyInfo?.progress_percent],
  () => {
    if (props.visible && props.intimacyInfo) runCountAnimation()
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  if (burstTimer) clearTimeout(burstTimer)
  if (animFrameId !== null) cancelAnimationFrame(animFrameId)
})
</script>

<style scoped lang="scss">
// 桌面端：与「房间信息 / 双人笔记」一致的右侧暖纸平铺面板
.v2-int-layer {
  width: 326px;
  flex-shrink: 0;
  height: 100%;
  display: flex;
}

.v2-int-panel {
  width: 100%;
  height: 100%;
  background: var(--v2-bg-canvas);
  border-left: 1px solid var(--v2-line);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.v2-int-grabber {
  display: none;
}

.v2-int-head {
  height: var(--v2-header-h);
  padding: 0 12px 0 18px;
  border-bottom: 1px solid var(--v2-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.v2-int-head__title {
  display: inline-flex;
  align-items: center;
  gap: 8px;

  h3 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--v2-ink-1);
  }
}

.v2-int-head__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--lv-color, var(--v2-rose)) 55%, transparent);
  transition: background-color 220ms ease, transform 220ms ease;

  &.is-live {
    background: var(--lv-color, var(--v2-rose));
    animation: v2-dot-breathe 2.2s ease-in-out infinite;
  }
}

@keyframes v2-dot-breathe {
  0%, 100% { transform: scale(1); opacity: 0.78; }
  50% { transform: scale(1.28); opacity: 1; }
}

.v2-int-close {
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, transform 160ms ease;

  svg {
    width: 16px;
    height: 16px;
  }

  &:hover {
    background: var(--v2-bg-hover);
    color: var(--v2-ink-1);
  }

  &:active {
    transform: scale(0.92);
  }
}

.v2-int-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 14px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;

  &::-webkit-scrollbar {
    width: 4px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(128, 120, 108, 0.18);
    border-radius: 999px;
  }
}

// 面板展开错峰入场编排
.v2-stagger {
  animation: v2-stagger-in 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: calc(var(--stagger, 0) * 55ms);
}

@keyframes v2-stagger-in {
  from {
    opacity: 0;
    transform: translate3d(0, 10px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

// 1. 灵动柔光双人羁绊舞台
.v2-int-stage {
  position: relative;
  flex-shrink: 0;
  overflow: hidden;
  border-radius: 18px;
  padding: 22px 14px 18px;
  background: var(--v2-bg-surface);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

// 柔和纸感呼吸水彩光晕（纯色柔雾，零生硬投影）
.v2-int-aura {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}

.v2-int-aura__blob {
  position: absolute;
  border-radius: 50%;
  filter: blur(36px);
  opacity: 0.16;
  will-change: transform;

  &.is-a {
    width: 150px;
    height: 150px;
    top: -48px;
    left: -24px;
    background: var(--lv-color, var(--v2-rose));
    animation: v2-aura-drift-a 8.5s ease-in-out infinite alternate;
  }

  &.is-b {
    width: 136px;
    height: 136px;
    bottom: -56px;
    right: -20px;
    background: var(--lv-light, var(--v2-rose));
    animation: v2-aura-drift-b 10s ease-in-out infinite alternate;
  }
}

@keyframes v2-aura-drift-a {
  0% { transform: translate3d(0, 0, 0) scale(1); }
  100% { transform: translate3d(24px, 14px, 0) scale(1.14); }
}

@keyframes v2-aura-drift-b {
  0% { transform: translate3d(0, 0, 0) scale(1); }
  100% { transform: translate3d(-22px, -12px, 0) scale(1.12); }
}

.v2-int-duo {
  position: relative;
  z-index: 1;
  width: 100%;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  gap: 4px;
  margin-bottom: 14px;
}

.v2-int-person {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 72px;
  flex-shrink: 0;

  span {
    max-width: 100%;
    font-size: 12px;
    color: var(--v2-ink-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.v2-int-av-ring {
  padding: 2.5px;
  border-radius: 18px;
  border: 1.5px solid transparent;
  transition: transform 240ms cubic-bezier(0.22, 1.15, 0.36, 1), border-color 260ms ease;

  &:hover {
    transform: translateY(-2px);
  }

  &.is-live {
    border-color: color-mix(in srgb, var(--lv-color, var(--v2-rose)) 38%, transparent);
  }
}

.v2-int-ghost-av {
  width: 46px;
  height: 46px;
  border-radius: 15px;
  border: 1.5px dashed var(--v2-line-strong);
  background: var(--v2-bg-canvas);
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  font-size: 16px;
  font-weight: 500;
}

// 动态丝线连结区
.v2-int-link-zone {
  position: relative;
  width: 96px;
  height: 52px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.v2-int-silk {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.v2-int-silk__base {
  stroke: color-mix(in srgb, var(--lv-color, var(--v2-rose)) 22%, transparent);
}

.v2-int-silk__flow {
  stroke: var(--lv-color, var(--v2-rose));
  stroke-dasharray: 18 78;
  stroke-dashoffset: 0;
  opacity: 0.72;
  animation: v2-silk-travel 3.2s linear infinite;

  &.is-live {
    opacity: 1;
    animation-duration: 2s;
  }
}

@keyframes v2-silk-travel {
  from { stroke-dashoffset: 96; }
  to { stroke-dashoffset: 0; }
}

// 中心可点击心跳按钮
.v2-int-bond {
  position: relative;
  z-index: 2;
  width: 34px;
  height: 34px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: color-mix(in srgb, var(--lv-color, var(--v2-rose)) 14%, var(--v2-bg-surface));
  color: var(--lv-color, var(--v2-rose));
  display: grid;
  place-items: center;
  cursor: pointer;
  overflow: visible;
  transition: transform 220ms cubic-bezier(0.22, 1.25, 0.36, 1), background-color 180ms ease;

  &:hover {
    transform: scale(1.09);
    background: color-mix(in srgb, var(--lv-color, var(--v2-rose)) 20%, var(--v2-bg-surface));
  }

  &:active {
    transform: scale(0.88);
  }

  &.is-waiting {
    cursor: default;
    color: var(--v2-ink-3);
    background: var(--v2-bg-pill);
  }

  &.is-live .v2-int-heart-svg {
    animation: v2-heart-lubdub 2s ease-in-out infinite;
  }

  &.is-bursting .v2-int-heart-svg {
    animation: v2-heart-pop 520ms cubic-bezier(0.22, 1.35, 0.36, 1);
  }
}

.v2-int-heart-svg {
  position: relative;
  z-index: 2;
  width: 15px;
  height: 15px;
  display: block;
}

@keyframes v2-heart-lubdub {
  0%, 100% { transform: scale(1); }
  14% { transform: scale(1.16); }
  28% { transform: scale(1); }
  42% { transform: scale(1.1); }
  62% { transform: scale(1); }
}

@keyframes v2-heart-pop {
  0% { transform: scale(0.82); }
  40% { transform: scale(1.3); }
  72% { transform: scale(0.95); }
  100% { transform: scale(1); }
}

.v2-int-bond__ring {
  position: absolute;
  inset: -1px;
  border: 1.5px solid var(--lv-color, var(--v2-rose));
  border-radius: 50%;
  opacity: 0;
  pointer-events: none;
  animation: v2-int-pulse 2.6s cubic-bezier(0.25, 0.1, 0.25, 1) infinite;

  &.is-r2 {
    animation-delay: 1.3s;
  }
}

@keyframes v2-int-pulse {
  0% { transform: scale(0.92); opacity: 0.42; }
  80%, 100% { transform: scale(1.75); opacity: 0; }
}

// 点击爱心微光粒子绽放
.v2-int-burst-ring {
  position: absolute;
  inset: 0;
  border: 1.5px solid var(--lv-color, var(--v2-rose));
  border-radius: 50%;
  pointer-events: none;
  animation: v2-burst-ring-out 620ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
}

@keyframes v2-burst-ring-out {
  0% { transform: scale(0.8); opacity: 0.72; }
  100% { transform: scale(2.35); opacity: 0; }
}

.v2-int-mote {
  --mx: 0px;
  --my: 0px;
  position: absolute;
  top: 50%;
  left: 50%;
  width: 4.5px;
  height: 4.5px;
  margin: -2.25px 0 0 -2.25px;
  border-radius: 50%;
  background: var(--lv-color, var(--v2-rose));
  pointer-events: none;
  animation: v2-mote-fly 680ms cubic-bezier(0.16, 1, 0.3, 1) forwards;

  &.m-1 { --mx: -34px; --my: -4px; }
  &.m-2 { --mx: -25px; --my: -26px; }
  &.m-3 { --mx: 0px;   --my: -36px; }
  &.m-4 { --mx: 25px;  --my: -26px; }
  &.m-5 { --mx: 34px;  --my: -4px; }
  &.m-6 { --mx: 24px;  --my: 24px; }
  &.m-7 { --mx: 0px;   --my: 32px; }
  &.m-8 { --mx: -24px; --my: 24px; }
}

@keyframes v2-mote-fly {
  0% {
    opacity: 0;
    transform: translate3d(0, 0, 0) scale(0.3);
  }
  24% {
    opacity: 0.95;
    transform: translate3d(calc(var(--mx) * 0.35), calc(var(--my) * 0.35), 0) scale(1.15);
  }
  100% {
    opacity: 0;
    transform: translate3d(var(--mx), var(--my), 0) scale(0.2);
  }
}

// 流光称号 + 徽章
.v2-int-level {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.v2-int-level__name {
  margin: 0;
  font-family: var(--v2-font-serif);
  font-size: 20px;
  font-weight: 600;
  line-height: 1.28;
  letter-spacing: 0.03em;
  background-image: linear-gradient(
    105deg,
    var(--lv-color, var(--v2-rose)) 0%,
    var(--lv-light, #E8B8B8) 28%,
    var(--lv-color, var(--v2-rose)) 52%,
    var(--lv-light, #E8B8B8) 78%,
    var(--lv-color, var(--v2-rose)) 100%
  );
  background-size: 220% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  color: transparent;
  animation: v2-silk-shimmer var(--lv-flow-speed, 4.8s) linear infinite;
}

@keyframes v2-silk-shimmer {
  from { background-position: 0% 0; }
  to { background-position: 220% 0; }
}

.v2-int-lv-pill {
  height: 21px;
  padding: 0 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--lv-color, var(--v2-rose)) 12%, transparent);
  color: var(--lv-color, var(--v2-rose));
  font-size: 11px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
}

.v2-int-not-private-icon {
  width: 52px;
  height: 52px;
  margin: 4px auto 12px;
  border-radius: 16px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;

  svg {
    width: 22px;
    height: 22px;
  }
}

.v2-int-empty-title {
  position: relative;
  z-index: 1;
  margin: 0;
  font-size: 15.5px;
  font-weight: 600;
  color: var(--v2-ink-1);
}

.v2-int-desc {
  position: relative;
  z-index: 1;
  margin-top: 7px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--v2-ink-3);
  max-width: 248px;
}

.v2-int-enable-btn {
  position: relative;
  z-index: 1;
  margin-top: 14px;
  height: 34px;
  padding: 0 16px;
  border: none;
  border-radius: 999px;
  background: var(--v2-accent);
  color: var(--v2-ink-on-accent);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: opacity 150ms ease, transform 150ms ease;

  &:hover {
    opacity: 0.92;
  }

  &:active {
    transform: scale(0.97);
  }
}

.v2-int-online-chip {
  position: relative;
  z-index: 1;
  margin-top: 11px;
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--lv-color, var(--v2-rose)) 10%, transparent);
  color: var(--lv-color, var(--v2-rose));
  font-size: 11.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;

  i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--lv-color, var(--v2-rose));
    animation: v2-dot-breathe 2s ease-in-out infinite;
  }
}

.v2-int-copy-btn {
  position: relative;
  z-index: 1;
  margin-top: 13px;
  height: 30px;
  padding: 0 12px;
  border: none;
  border-radius: 999px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, transform 150ms ease;

  svg {
    width: 12.5px;
    height: 12.5px;
    opacity: 0.75;
  }

  &:hover {
    background: var(--v2-bg-pill-hover);
    color: var(--v2-ink-1);
  }

  &:active {
    transform: scale(0.96);
  }
}

// 2. 同屏互动实时进度卡
.v2-int-live-card {
  flex-shrink: 0;
  padding: 13px 14px;
  border-radius: 15px;
  background: color-mix(in srgb, var(--lv-color, var(--v2-rose)) 8%, var(--v2-bg-surface));
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.v2-int-live-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
}

.v2-int-live-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 500;
  color: var(--v2-ink-1);
}

.v2-live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--lv-color, var(--v2-rose));
  animation: v2-dot-breathe 1.6s ease-in-out infinite;
}

.v2-int-live-time {
  font-weight: 600;
  color: var(--lv-color, var(--v2-rose));
}

.v2-int-meet-track {
  position: relative;
  height: 22px;
  display: flex;
  align-items: center;
}

.v2-int-meet-bar {
  position: relative;
  width: 100%;
  height: 7px;
  border-radius: 999px;
  background: var(--v2-bg-pill);
  overflow: hidden;
}

.v2-int-meet-fill {
  position: absolute;
  top: 0;
  bottom: 0;
  background: var(--lv-color, var(--v2-rose));
  overflow: hidden;
  transition: width 360ms cubic-bezier(0.22, 1, 0.36, 1);

  &.is-left {
    left: 0;
    border-radius: 999px 0 0 999px;
  }

  &.is-right {
    right: 0;
    border-radius: 0 999px 999px 0;
  }
}

.v2-int-meet-heart {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--v2-bg-surface);
  color: var(--lv-color, var(--v2-rose));
  display: grid;
  place-items: center;
  transition: transform 280ms cubic-bezier(0.22, 1.3, 0.36, 1);

  svg {
    width: 12px;
    height: 12px;
  }

  &.is-done {
    transform: translate(-50%, -50%) scale(1.2);
  }
}

.v2-meet-ripple {
  position: absolute;
  inset: -3px;
  border: 1.5px solid var(--lv-color, var(--v2-rose));
  border-radius: 50%;
  animation: v2-burst-ring-out 780ms ease-out infinite;
}

.v2-int-live-msg-wrap {
  min-height: 18px;
  overflow: hidden;
}

.v2-int-live-msg {
  font-size: 12px;
  color: var(--v2-ink-2);
  text-align: center;
}

.v2-msg-swap-enter-active,
.v2-msg-swap-leave-active {
  transition: opacity 200ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.v2-msg-swap-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

.v2-msg-swap-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

// 3-5. 通用暖纸分组卡片
.v2-int-group {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.v2-int-label {
  padding: 0 10px;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  font-weight: 400;
  color: var(--v2-ink-3);
  letter-spacing: 0.04em;

  em {
    font-style: normal;
    font-size: 11px;
    letter-spacing: 0;
  }
}

.v2-int-card {
  border-radius: 15px;
  background: var(--v2-bg-surface);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.v2-int-progress-card {
  padding: 14px;
  gap: 11px;
}

.v2-int-prog-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;

  span {
    font-size: 13px;
    color: var(--v2-ink-2);
  }

  strong {
    font-size: 14px;
    font-weight: 600;
    color: var(--lv-color, var(--v2-rose));
  }
}

// 流光丝滑进度条（0% 保留柔光起点，避免空白死板）
.v2-int-bar {
  width: 100%;
  height: 8px;
  border-radius: 999px;
  background: var(--v2-bg-pill);
  overflow: hidden;
}

.v2-int-bar__fill {
  position: relative;
  display: block;
  height: 100%;
  min-width: 8px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--lv-color, var(--v2-rose)), var(--lv-light, var(--v2-rose)));
  overflow: hidden;
  transition: width 640ms cubic-bezier(0.22, 1, 0.36, 1);

  &.is-zero {
    opacity: 0.55;
  }
}

.v2-sheen {
  position: absolute;
  inset: 0;
  width: 55%;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.42), transparent);
  transform: translateX(-120%);
  animation: v2-bar-sheen 2.8s ease-in-out infinite;
  pointer-events: none;
}

@keyframes v2-bar-sheen {
  0% { transform: translateX(-120%); }
  60%, 100% { transform: translateX(260%); }
}

.v2-bar-tip {
  position: absolute;
  right: 1.5px;
  top: 50%;
  transform: translateY(-50%);
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.85);
}

.v2-int-stats {
  display: flex;
  align-items: center;
  padding-top: 9px;
  margin-top: 1px;
  border-top: 1px solid var(--v2-line);
}

.v2-int-stat {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.v2-int-stat__label {
  font-size: 11.5px;
  color: var(--v2-ink-3);
}

.v2-int-stat__val {
  font-size: 15px;
  font-weight: 600;
  color: var(--v2-ink-1);

  em {
    font-style: normal;
    font-size: 11.5px;
    font-weight: 400;
    color: var(--v2-ink-3);
    margin-left: 2px;
  }
}

.v2-int-stat__sep {
  width: 1px;
  height: 26px;
  background: var(--v2-line);
  margin: 0 12px;
  flex-shrink: 0;
}

.v2-int-row {
  position: relative;
  width: 100%;
  min-height: 48px;
  padding: 9px 14px;
  border: none;
  border-radius: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  transition: background-color 140ms ease;

  & + .v2-int-row::before {
    content: '';
    position: absolute;
    left: 50px;
    right: 14px;
    top: 0;
    height: 1px;
    background: var(--v2-line);
  }

  &.is-btn {
    cursor: pointer;

    &:hover,
    &:active {
      background: var(--v2-bg-hover);
    }
  }
}

.v2-int-ic {
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  flex-shrink: 0;

  svg {
    width: 14px;
    height: 14px;
  }

  &.is-rose {
    background: var(--v2-rose-soft);
    color: var(--v2-rose);
  }
}

.v2-int-row__label {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 400;
  color: var(--v2-ink-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.v2-int-val {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  color: var(--v2-ink-3);
  flex-shrink: 0;
}

.v2-int-chev {
  width: 14px;
  height: 14px;
  color: var(--v2-ink-3);
  opacity: 0.72;
  transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1);

  &.is-open {
    transform: rotate(180deg);
  }
}

// 丝滑手风琴等级时间轴（0fr -> 1fr 平滑展开）
.v2-int-accordion {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 300ms cubic-bezier(0.22, 1, 0.36, 1);

  &.is-open {
    grid-template-rows: 1fr;

    .v2-int-step {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }
  }
}

.v2-int-accordion__inner {
  overflow: hidden;
}

.v2-int-ladder {
  border-top: 1px solid var(--v2-line);
  padding: 8px 10px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.v2-int-step {
  position: relative;
  height: 34px;
  padding: 0 8px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
  color: var(--v2-ink-3);
  opacity: 0;
  transform: translate3d(0, 5px, 0);
  transition: opacity 220ms ease var(--step-delay, 0ms), transform 260ms cubic-bezier(0.22, 1, 0.36, 1) var(--step-delay, 0ms);

  &.is-reached {
    color: var(--v2-ink-2);
  }

  &.is-current {
    background: color-mix(in srgb, var(--lv-color, var(--v2-rose)) 8%, transparent);
    color: var(--v2-ink-1);
    font-weight: 500;
  }

  // 纵向连接细线
  &:not(:last-child) .v2-int-step__rail::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 21px;
    width: 1.5px;
    height: 22px;
    transform: translateX(-50%);
    background: var(--v2-line-strong);
  }

  &.is-reached:not(.is-current):not(:last-child) .v2-int-step__rail::after {
    background: color-mix(in srgb, var(--step-color) 42%, transparent);
  }
}

.v2-int-step__rail {
  position: relative;
  width: 14px;
  height: 100%;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.v2-int-step__dot {
  position: relative;
  z-index: 1;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--v2-bg-pill-hover);
  transition: transform 200ms ease, background-color 200ms ease;

  .is-reached & {
    background: var(--step-color);
  }

  .is-current & {
    width: 8px;
    height: 8px;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--step-color) 22%, transparent);
  }
}

.v2-int-step__name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  em {
    font-style: normal;
    margin-right: 6px;
    font-size: 11.5px;
    opacity: 0.72;
  }
}

.v2-int-step__now {
  height: 19px;
  padding: 0 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--lv-color, var(--v2-rose)) 14%, transparent);
  color: var(--lv-color, var(--v2-rose));
  font-size: 10.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
}

.v2-int-step__exp {
  font-size: 11.5px;
  color: var(--v2-ink-3);
  flex-shrink: 0;
}

// 弹性果冻触感开关
.v2-switch {
  width: 42px;
  height: 24px;
  padding: 2.5px;
  border-radius: 999px;
  border: none;
  background: var(--v2-bg-pill-hover);
  cursor: pointer;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  transition: background-color 200ms ease;

  span {
    width: 19px;
    height: 19px;
    border-radius: 50%;
    background: var(--v2-ink-on-accent);
    box-shadow: 0 1px 2px rgba(48, 39, 27, 0.08);
    transition: transform 280ms cubic-bezier(0.34, 1.38, 0.64, 1), width 160ms ease;
  }

  &:active span {
    width: 22px;
  }

  &.is-on {
    background: var(--v2-accent);

    span {
      transform: translateX(18px);
    }

    &:active span {
      transform: translateX(15px);
    }
  }
}

.v2-int-loading {
  min-height: 200px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  font-size: 13px;
  color: var(--v2-ink-3);
}

.v2-int-spinner {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid var(--v2-line-strong);
  border-top-color: var(--lv-color, var(--v2-rose));
  animation: v2-int-spin 0.8s linear infinite;
}

@keyframes v2-int-spin {
  to { transform: rotate(360deg); }
}

.tabular {
  font-variant-numeric: tabular-nums;
}

.v2-int-fade-enter-active,
.v2-int-fade-leave-active {
  transition: opacity 200ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.v2-int-fade-enter-from,
.v2-int-fade-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

// 桌面右侧滑入动画
.v2-intimacy-slide-enter-active,
.v2-intimacy-slide-leave-active {
  transition: opacity 180ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.v2-intimacy-slide-enter-from,
.v2-intimacy-slide-leave-to {
  opacity: 0;
  transform: translate3d(18px, 0, 0);
}

// 移动端：丝滑底部圆角抽屉
@media (max-width: 768px) {
  .v2-int-layer {
    position: fixed;
    inset: 0;
    width: auto;
    height: auto;
    z-index: 60;
    background: rgba(20, 18, 15, 0.42);
    align-items: flex-end;
    justify-content: center;
  }

  .v2-int-panel {
    width: 100%;
    height: auto;
    max-height: 86dvh;
    border-left: none;
    border-radius: 22px 22px 0 0;
    background: var(--v2-bg-canvas);
    overflow: hidden;
  }

  .v2-int-grabber {
    display: block;
    width: 36px;
    height: 4px;
    margin: 10px auto 2px;
    border-radius: 999px;
    background: var(--v2-line-strong);
    flex-shrink: 0;
  }

  .v2-int-head {
    height: 44px;
    padding: 0 12px 0 18px;
    border-bottom: none;
  }

  .v2-int-body {
    padding: 4px 16px calc(22px + env(safe-area-inset-bottom, 0px));
  }

  .v2-int-row {
    min-height: 50px;
  }

  .v2-int-row__label {
    font-size: 14.5px;
  }

  .v2-intimacy-slide-enter-active,
  .v2-intimacy-slide-leave-active {
    transition: opacity 200ms ease;

    .v2-int-panel {
      transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
    }
  }

  .v2-intimacy-slide-enter-from,
  .v2-intimacy-slide-leave-to {
    opacity: 0;
    transform: none;

    .v2-int-panel {
      transform: translate3d(0, 42px, 0);
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .v2-stagger,
  .v2-int-head__dot,
  .v2-int-aura__blob,
  .v2-int-silk__flow,
  .v2-int-bond__ring,
  .v2-int-heart-svg,
  .v2-int-level__name,
  .v2-sheen,
  .v2-int-spinner,
  .v2-live-dot,
  .v2-meet-ripple {
    animation: none !important;
  }
}
</style>
