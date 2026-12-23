<template>
  <Teleport to="body">
    <!-- 通话结束 / 异常轻提示 -->
    <Transition name="v2vc-toast-morph">
      <div
        v-if="!call.isBusy && call.errorMessage"
        class="v2-root v2vc-toast"
        :data-v2-accent="accent"
        role="alert"
      >
        <span class="v2vc-toast__dot" aria-hidden="true" />
        <span class="v2vc-toast__text">{{ call.errorMessage }}</span>
        <button type="button" class="v2vc-toast__close" aria-label="关闭提示" @click="call.clearError()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    </Transition>

    <!-- 1. 可自由拖拽与自动贴边吸附的悬浮通话胶囊（支持鼠标/触控拖拽换位、点击丝滑展开） -->
    <Transition name="v2vc-island-morph" :duration="{ enter: 320, leave: 240 }">
      <div
        v-if="showMini"
        ref="miniRef"
        key="mini"
        class="v2-root v2vc-mini"
        :class="{ 'is-dragging': isDraggingMini, 'is-snapping': isSnappingMini, 'is-ending': isEnding }"
        :data-v2-accent="accent"
        :style="miniStyle"
        @pointerdown="onMiniPointerDown"
        @pointermove="onMiniPointerMove"
        @pointerup="onMiniPointerUp"
        @pointercancel="onMiniPointerUp"
      >
        <span class="v2vc-mini__grip" aria-hidden="true">
          <i /><i /><i /><i />
        </span>

        <button type="button" class="v2vc-mini__main" @click="onMiniMainClick">
          <span class="v2vc-mini__av">
            <V2Avatar :src="displayAvatarUrl" :name="displayNickname || '通'" :size="34" :radius="11" tone="rose" />
            <span class="v2vc-mini__dot" :class="{ 'is-live': isActive && !isEnding }" />
          </span>

          <span class="v2vc-mini__info">
            <strong>{{ displayNickname || '语音通话' }}</strong>
            <span class="v2vc-mini__sub tabular">
              <span v-if="isActive && !isEnding" class="v2vc-mini-bars" aria-hidden="true">
                <i
                  v-for="i in 3"
                  :key="i"
                  :style="{ transform: `scaleY(${miniBarScale(i)})` }"
                />
              </span>
              <span>{{ isEnding ? '通话已结束' : (screenSharing ? '屏幕共享中' : statusText) }}</span>
            </span>
          </span>

          <span class="v2vc-mini__expand" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
              <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
            </svg>
          </span>
        </button>

        <button
          type="button"
          class="v2vc-mini__end"
          aria-label="挂断"
          @pointerdown.stop
          @click.stop="handleEndCall"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" transform="rotate(135 12 12)" />
          </svg>
        </button>
      </div>
    </Transition>

    <!-- 2. 主通话舞台（桌面居中剧场卡 / 手机全屏；展开/缩小朝胶囊真实坐标自然形变，挂断平滑收尾） -->
    <Transition name="v2vc-stage-morph" :duration="{ enter: 340, leave: 280 }">
      <div
        v-if="showFullStage"
        key="full"
        class="v2-root v2vc-backdrop"
        :class="{ 'is-minimizing': stageTransitionMode === 'minimize', 'is-ending': isEnding }"
        :style="stageMorphVars"
        :data-v2-accent="accent"
        :data-state="call.state"
      >
        <div
          class="v2vc-shell"
          :class="{
            'is-active': isActive,
            'is-screen': !!call.remoteScreenStream,
            'is-ringing': isIncoming,
            'is-ending': isEnding
          }"
          role="dialog"
          aria-modal="true"
          aria-label="语音通话"
        >
          <!-- 顶部栏 -->
          <header class="v2vc-top">
            <button
              v-if="canMinimize"
              type="button"
              class="v2vc-top-btn"
              title="缩小为悬浮条"
              aria-label="缩小通话"
              @click="minimize"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            <span v-else class="v2vc-top-spacer" />

            <!-- 顶部实时状态徽标（丝滑形变切换） -->
            <div class="v2vc-top-badge">
              <span class="v2vc-top-dot" :class="{ 'is-live': isActive, 'is-warn': call.state === 'recovering' }" />
              <span>{{ call.remoteScreenStream || screenSharing ? '屏幕共享' : '语音通话' }}</span>
            </div>

            <button
              v-if="isActive"
              type="button"
              class="v2vc-top-btn"
              :class="{ 'is-active': showSoundSettings }"
              title="声音设置"
              aria-label="声音设置"
              @click="showSoundSettings = !showSoundSettings"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <line x1="4" y1="21" x2="4" y2="14" />
                <line x1="4" y1="10" x2="4" y2="3" />
                <line x1="12" y1="21" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12" y2="3" />
                <line x1="20" y1="21" x2="20" y2="16" />
                <line x1="20" y1="12" x2="20" y2="3" />
                <line x1="1" y1="14" x2="7" y2="14" />
                <line x1="9" y1="8" x2="15" y2="8" />
                <line x1="17" y1="16" x2="23" y2="16" />
              </svg>
            </button>
            <span v-else class="v2vc-top-spacer" />
          </header>

          <!-- 主内容舞台 -->
          <main class="v2vc-body" :class="{ 'is-screen': !!call.remoteScreenStream }">
            <!-- 远程屏幕共享画面 -->
            <section
              v-if="call.remoteScreenStream"
              ref="screenStage"
              class="v2vc-screen"
              :class="{
                'is-expanded': screenExpanded,
                'is-landscape': screenLandscape,
                'is-filling': screenExpanded && screenFill,
              }"
              aria-label="对方共享的屏幕"
              @keydown.esc="closeScreenFullscreen"
            >
              <div ref="screenContent" class="v2vc-screen__content">
              <video
                ref="screenVideo"
                autoplay
                playsinline
                muted
                aria-label="共享画面"
                @playing="screenWaiting = false"
                @waiting="screenWaiting = true"
                @loadedmetadata="updateScreenDimensions"
                @resize="updateScreenDimensions"
              />
              <audio ref="screenAudioElement" class="v2vc-screen__audio" aria-label="共享声音" />

              <button v-if="screenPlayBlocked" type="button" class="v2vc-screen__pill v2vc-screen__play" @click="playSharedScreen">
                点按播放共享画面
              </button>
              <span v-else-if="screenWaiting" class="v2vc-screen__hint" role="status">等待共享画面…</span>

              <div class="v2vc-screen__meta" aria-live="polite">
                <span>{{ call.peerNickname || '对方' }}共享中</span>
                <span v-if="screenDimensions" class="tabular">{{ screenDimensions }}</span>
                <span v-if="call.remoteScreenHasAudio">{{ call.remoteScreenAudioMuted ? '声音已关' : '含声音' }}</span>
              </div>

              <div class="v2vc-screen__bar">
                <button
                  type="button"
                  class="v2vc-screen__pill"
                  @click="showSoundSettings = true; showShareSettings = false"
                >
                  音量
                </button>
                <button
                  v-if="call.remoteScreenHasAudio"
                  type="button"
                  class="v2vc-screen__pill"
                  :aria-pressed="call.remoteScreenAudioMuted"
                  @click="call.toggleRemoteScreenAudio()"
                >
                  {{ call.remoteScreenAudioMuted ? '打开声音' : '关闭声音' }}
                </button>
                <button
                  v-if="screenAudioBlocked && !call.remoteScreenAudioMuted"
                  type="button"
                  class="v2vc-screen__pill"
                  @click="playSharedAudio"
                >
                  点按播放声音
                </button>
                <button type="button" class="v2vc-screen__pill" :aria-pressed="screenLandscape" @click="toggleLandscape">
                  {{ screenLandscape ? '退出横屏' : '横屏' }}
                </button>
                <button v-if="screenExpanded" type="button" class="v2vc-screen__pill" @click="screenFill = !screenFill">
                  {{ screenFill ? '完整画面' : '铺满' }}
                </button>
                <button
                  type="button"
                  class="v2vc-screen__pill"
                  :aria-pressed="screenExpanded"
                  @click="toggleScreenFullscreen"
                >
                  {{ screenExpanded ? '退出全屏' : '全屏' }}
                </button>
              </div>
              </div>
            </section>

            <!-- 语音主角区：纯 GPU 物理形变 + 纸感实时说话波纹光晕（零卡顿、零霓虹感） -->
            <section v-else class="v2vc-hero" :class="{ 'is-active': isActive }">
              <div class="v2vc-av-stage" :class="{ 'is-active': isActive }">
                <!-- 呼叫/响铃态：克制细线涟漪，接通时平滑淡出 -->
                <Transition name="v2vc-radar-fade">
                  <div v-if="!isActive && !isEnding" class="v2vc-radar-group" aria-hidden="true">
                    <span class="v2vc-radar is-r1" />
                    <span class="v2vc-radar is-r2" />
                  </div>
                </Transition>

                <!-- 接通态：对方说话时的温润纸感双层呼吸光晕（水彩晕染 + 细线轮廓，随音量丝滑插值） -->
                <Transition name="v2vc-radar-fade">
                  <div v-if="isActive && !isEnding" class="v2vc-speak-aura" aria-hidden="true">
                    <span class="v2vc-speak-wash" :style="speakWashStyle" />
                    <span class="v2vc-speak-ring" :style="speakRingStyle" />
                  </div>
                </Transition>

                <div class="v2vc-av-frame" :class="{ 'is-active': effectiveActive }" :style="avatarFrameStyle">
                  <V2Avatar
                    :src="displayAvatarUrl"
                    :name="displayNickname || '?'"
                    :size="104"
                    :radius="32"
                    tone="rose"
                  />
                </div>
              </div>

              <h1 class="v2vc-name">{{ displayNickname || '未知用户' }}</h1>

              <!-- 状态胶囊：呼叫/连接 -> 接通计时 -> 挂断结束 丝滑位移切换 -->
              <div class="v2vc-status-slot">
                <Transition name="v2vc-status-swap" mode="out-in">
                  <div v-if="isEnding" key="ending" class="v2vc-status-pill is-ending tabular">
                    <span>{{ displayEndText }}</span>
                  </div>
                  <div v-else-if="isActive" key="live" class="v2vc-status-pill is-live tabular">
                    <i class="v2vc-live-dot" />
                    <span>{{ durationText }}</span>
                    <span class="v2vc-pill-bars" aria-hidden="true">
                      <i
                        v-for="i in 3"
                        :key="i"
                        :style="{ transform: `scaleY(${miniBarScale(i)})` }"
                      />
                    </span>
                  </div>
                  <div v-else :key="call.state" class="v2vc-status-pill">
                    <span>{{ statusText }}</span>
                    <span class="v2vc-wait-dots" aria-hidden="true"><i /><i /><i /></span>
                  </div>
                </Transition>
              </div>

              <p v-if="screenSharing" class="v2vc-sub-note" role="status">正在共享你的屏幕</p>
              <p v-if="call.screenShareError" class="v2vc-sub-note is-err" role="status">{{ call.screenShareError }}</p>
            </section>

            <!-- 屏幕共享时的紧凑同行姓名与计时 -->
            <div v-if="call.remoteScreenStream" class="v2vc-screen-peer">
              <strong>{{ call.peerNickname || '对方' }}</strong>
              <span class="v2vc-status-pill is-live tabular">
                <i class="v2vc-live-dot" />
                <span>{{ durationText }}</span>
              </span>
            </div>

            <!-- 异常提示横幅（挂断收尾过渡期间不闪出「通话结束」错误条） -->
            <div v-if="call.errorMessage && !isEnding" class="v2vc-error" role="alert">
              <span>{{ call.errorMessage }}</span>
              <button type="button" class="v2vc-error__close" aria-label="关闭提示" @click="call.clearError()">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>

            <!-- 播放受阻一键恢复 -->
            <button
              v-if="isActive && call.remotePlayBlocked"
              type="button"
              class="v2vc-resume-btn"
              @click="call.resumeRemotePlayback()"
            >
              点按恢复对方声音
            </button>

            <!-- 接通后纯 GPU 丝滑淡入：零高度回流、零卡顿的紧凑双行音频控制条 -->
            <div
              v-if="!call.remoteScreenStream"
              class="v2vc-console-morph"
              :class="{ 'is-open': isActive && !isEnding }"
              :aria-hidden="!isActive || isEnding"
            >
              <section class="v2vc-console" aria-label="通话音频控制台">
                <!-- 双声道独立轻量指示条 -->
                <div class="v2vc-meters">
                  <div class="v2vc-meter-chip" :class="{ 'is-muted': call.muted }">
                    <span class="v2vc-meter__lbl">{{ call.muted ? '已闭麦' : '我' }}</span>
                    <span class="v2vc-meter__bars" :class="{ 'is-muted': call.muted }" aria-hidden="true">
                      <i
                        v-for="i in 5"
                        :key="i"
                        :style="{ transform: `scaleY(${barScale(i, call.muted ? 0 : smoothLocalLevel)})` }"
                      />
                    </span>
                  </div>

                  <div class="v2vc-meter-chip" :class="{ 'is-idle': !call.remoteLevelVisible }">
                    <span class="v2vc-meter__lbl">对方</span>
                    <span class="v2vc-meter__bars" aria-hidden="true">
                      <i
                        v-for="i in 5"
                        :key="i"
                        :style="{ transform: `scaleY(${barScale(i, call.remoteLevelVisible ? smoothRemoteLevel : 0)})` }"
                      />
                    </span>
                  </div>
                </div>

                <!-- 音量增益轻量胶囊条 -->
                <div class="v2vc-gain">
                  <svg class="v2vc-gain__ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M11 5 6 9H2v6h4l5 4V5z" />
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  </svg>
                  <input
                    class="v2vc-range"
                    type="range"
                    min="0"
                    max="5"
                    step="0.1"
                    aria-label="对方声音增益"
                    :style="{ '--v2vc-pct': `${remoteGainPct}%` }"
                    :value="call.remoteGainValue"
                    :disabled="call.speakerMuted"
                    @input="call.setRemoteGain(Number(($event.target as HTMLInputElement).value))"
                  />
                  <span class="v2vc-gain__val tabular">{{ call.remoteGainValue.toFixed(1) }}x</span>
                </div>

                <div v-if="call.inputLabel || call.outputLabel" class="v2vc-device-line">
                  {{ call.inputLabel || (call.outputLabel ? '默认麦克风' : '') }}
                  <template v-if="call.outputLabel"> · {{ call.outputLabel }}</template>
                </div>
              </section>
            </div>
          </main>

          <!-- 底部控制区：打开/接通按序展开，挂断时反向错峰按序收拢（绝不堆叠闪烁） -->
          <footer class="v2vc-foot">
            <div class="v2vc-dock" :class="{ 'is-incoming': effectiveIncoming, 'is-ending': isEnding }">
              <TransitionGroup name="v2vc-ctrl-pop">
                <template v-if="effectiveIncoming">
                  <button key="decline" type="button" class="v2vc-ctrl is-lg is-danger" style="--ctrl-delay: 0ms; --ctrl-out-delay: 40ms" @click="handleDeclineCall">
                    <span class="v2vc-ctrl__ic">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" transform="rotate(135 12 12)" />
                      </svg>
                    </span>
                    <span>拒接</span>
                  </button>

                  <button key="accept" type="button" class="v2vc-ctrl is-lg is-accept" style="--ctrl-delay: 40ms; --ctrl-out-delay: 0ms" @click="call.acceptCall()">
                    <span class="v2vc-ctrl__ic">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                    </span>
                    <span>接听</span>
                  </button>
                </template>

                <template v-else>
                  <button
                    v-if="effectiveInSessionControls"
                    key="mute"
                    type="button"
                    class="v2vc-ctrl"
                    :class="{ 'is-on': call.muted }"
                    style="--ctrl-delay: 0ms; --ctrl-out-delay: 90ms"
                    @click="call.toggleMute()"
                  >
                    <span class="v2vc-ctrl__ic">
                      <svg v-if="!call.muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                        <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8" />
                      </svg>
                      <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M1 1l22 22" />
                        <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
                        <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23M12 19v4M8 23h8" />
                      </svg>
                    </span>
                    <span>{{ call.muted ? '已闭麦' : '闭麦' }}</span>
                  </button>

                  <button
                    v-if="effectiveActive"
                    key="speaker"
                    type="button"
                    class="v2vc-ctrl"
                    :class="{ 'is-on': call.speakerMuted }"
                    style="--ctrl-delay: 40ms; --ctrl-out-delay: 60ms"
                    @click="call.toggleSpeaker()"
                  >
                    <span class="v2vc-ctrl__ic">
                      <svg v-if="!call.speakerMuted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M11 5 6 9H2v6h4l5 4V5z" />
                        <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" />
                      </svg>
                      <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M11 5 6 9H2v6h4l5 4V5z" />
                        <path d="m23 9-6 6M17 9l6 6" />
                      </svg>
                    </span>
                    <span>{{ call.speakerMuted ? '已静音' : '声音' }}</span>
                  </button>

                  <button
                    v-if="effectiveActive"
                    key="sidetone"
                    type="button"
                    class="v2vc-ctrl"
                    :class="{ 'is-on': call.sidetone && !call.muted }"
                    style="--ctrl-delay: 80ms; --ctrl-out-delay: 30ms"
                    title="耳返：听到自己的声音，建议佩戴耳机"
                    @click="call.toggleSidetone()"
                  >
                    <span class="v2vc-ctrl__ic">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                        <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3v5zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3v5z" />
                      </svg>
                    </span>
                    <span>{{ call.sidetone ? (call.muted ? '耳返暂停' : '耳返开') : '耳返' }}</span>
                  </button>

                  <button
                    v-if="effectiveShowShare"
                    key="share"
                    type="button"
                    class="v2vc-ctrl"
                    :class="{ 'is-on': screenSharing }"
                    style="--ctrl-delay: 120ms; --ctrl-out-delay: 0ms"
                    :disabled="!call.screenShareReady || isEnding"
                    :title="!call.screenShareReady ? '当前通话尚不能发起共享' : undefined"
                    @click="screenStarting ? call.stopScreenShare() : (showShareSettings = true)"
                  >
                    <span class="v2vc-ctrl__ic">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="4" width="18" height="13" rx="2" />
                        <path d="M8 21h8m-4-4v4m-3-10 3-3 3 3m-3-3v6" />
                      </svg>
                    </span>
                    <span>{{ screenSharingLabel }}</span>
                  </button>

                  <button key="end" type="button" class="v2vc-ctrl is-danger" style="--ctrl-delay: 0ms; --ctrl-out-delay: 120ms" @click="handleEndCall">
                    <span class="v2vc-ctrl__ic">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" transform="rotate(135 12 12)" />
                      </svg>
                    </span>
                    <span>挂断</span>
                  </button>
                </template>
              </TransitionGroup>
            </div>
          </footer>

          <!-- 屏幕共享设置底部抽屉（原生暖纸风，零原生丑 select/checkbox） -->
          <Transition name="v2vc-sheet-morph">
            <div v-if="isActive && showShareSettings" class="v2vc-sheet-mask" @click.self="showShareSettings = false">
              <section class="v2vc-sheet" role="dialog" aria-modal="true" aria-label="屏幕共享设置">
                <span class="v2vc-sheet__grabber" aria-hidden="true" />
                <header class="v2vc-sheet__head">
                  <h3>屏幕共享</h3>
                  <button type="button" class="v2vc-sheet__done" @click="showShareSettings = false">关闭</button>
                </header>

                <div class="v2vc-sheet__body">
                  <p class="v2vc-sheet__hint">
                    共享视频时优先选择对应标签页，并在浏览器提示中开启「共享标签页声音」。
                  </p>

                  <div class="v2vc-sheet-card">
                    <div class="v2vc-sheet-row">
                      <div class="v2vc-sheet-row__text">
                        <span>共享设备声音</span>
                        <small>来源是否提供声音由浏览器决定</small>
                      </div>
                      <button
                        type="button"
                        class="v2vc-switch"
                        :class="{ 'is-on': call.screenShareIncludeAudio }"
                        role="switch"
                        :aria-checked="call.screenShareIncludeAudio"
                        @click="call.setScreenShareIncludeAudio(!call.screenShareIncludeAudio)"
                      >
                        <span />
                      </button>
                    </div>

                    <div class="v2vc-sheet-row is-col">
                      <div class="v2vc-sheet-row__text">
                        <span>画质</span>
                        <small>{{ call.screenShareActualSettings || '共享后显示实际输出' }}</small>
                      </div>
                      <div class="v2vc-seg">
                        <button
                          v-for="q in QUALITY_OPTIONS"
                          :key="q.value"
                          type="button"
                          class="v2vc-seg__btn"
                          :class="{ 'is-active': call.screenShareQuality === q.value }"
                          @click="call.setScreenShareQuality(q.value)"
                        >
                          {{ q.label }}
                        </button>
                      </div>
                    </div>

                    <div class="v2vc-sheet-row is-col">
                      <div class="v2vc-sheet-row__text">
                        <span>帧率</span>
                        <small>网络变差时会调整帧率和清晰度，稳定后自动回升</small>
                      </div>
                      <div class="v2vc-seg">
                        <button
                          v-for="fps in FPS_OPTIONS"
                          :key="fps.value"
                          type="button"
                          class="v2vc-seg__btn"
                          :class="{ 'is-active': call.screenShareFrameRate === fps.value }"
                          @click="call.setScreenShareFrameRate(fps.value)"
                        >
                          {{ fps.label }}
                        </button>
                      </div>
                    </div>
                  </div>

                  <p v-if="screenSharing" class="v2vc-sheet__hint" role="status">
                    正在共享你的屏幕{{ call.screenShareLocalHasAudio ? '和声音' : '（当前来源无声音）' }}
                  </p>
                  <p v-if="call.screenShareError" class="v2vc-sheet__err" role="status">{{ call.screenShareError }}</p>

                  <div class="v2vc-sheet__actions">
                    <button type="button" class="v2-btn v2-btn--ghost" @click="showShareSettings = false">
                      {{ screenSharing ? '返回通话' : '取消' }}
                    </button>
                    <button
                      v-if="screenSharing"
                      type="button"
                      class="v2-btn v2-btn--danger"
                      @click="call.stopScreenShare(); showShareSettings = false"
                    >
                      停止共享
                    </button>
                    <button
                      v-else
                      type="button"
                      class="v2-btn v2-btn--primary"
                      :disabled="!call.screenShareReady"
                      @click="startScreenShare"
                    >
                      开始共享
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </Transition>

          <!-- 全屏时声音抽屉仍在共享舞台中。 -->
          <Teleport :to="screenContent || 'body'" :disabled="!screenExpanded || !screenContent">
          <Transition name="v2vc-sheet-morph">
            <div v-if="isActive && showSoundSettings" class="v2vc-sheet-mask" @click.self="showSoundSettings = false">
              <section id="voice-sound-settings" class="v2vc-sheet" role="dialog" aria-modal="true" aria-label="声音设置">
                <span class="v2vc-sheet__grabber" aria-hidden="true" />
                <header class="v2vc-sheet__head">
                  <h3>声音设置</h3>
                  <button type="button" class="v2vc-sheet__done" @click="showSoundSettings = false">完成</button>
                </header>

                <div class="v2vc-sheet__body">
                  <div class="v2vc-sheet-card">
                    <div class="v2vc-sheet-row is-col">
                      <div class="v2vc-sheet-row__text">
                        <span>麦克风设备</span>
                        <small>{{ call.inputLabel || '自动选择（优先耳机麦克风）' }}</small>
                      </div>
                      <V2Select
                        class="v2vc-device-select"
                        :model-value="call.selectedInputDeviceId"
                        :options="inputDeviceOptions"
                        :disabled="call.inputBusy || call.processingBusy"
                        aria-label="麦克风设备"
                        @update:model-value="call.setInputDevice(String($event))"
                      />
                    </div>

                    <div v-if="call.remoteScreenStream" class="v2vc-sheet-row is-col">
                      <div class="v2vc-sheet-row__inline">
                        <span>通话声音</span>
                        <output class="tabular">{{ Math.round(call.remoteGainValue * 100) }}%</output>
                      </div>
                      <input
                        class="v2vc-range"
                        type="range"
                        min="0"
                        max="5"
                        step="0.05"
                        aria-label="通话声音"
                        :style="{ '--v2vc-pct': `${Math.min(100, Math.max(0, call.remoteGainValue / 5 * 100))}%` }"
                        :value="call.remoteGainValue"
                        :disabled="call.speakerMuted"
                        @input="call.setRemoteGain(Number(($event.target as HTMLInputElement).value))"
                      />
                    </div>

                    <div v-if="call.remoteScreenHasAudio" class="v2vc-sheet-row is-col">
                      <div class="v2vc-sheet-row__inline">
                        <span>共享电脑声音</span>
                        <output class="tabular">
                          {{ call.remoteScreenAudioMuted ? '已关闭' : `${Math.round(call.remoteScreenAudioVolume * 100)}%` }}
                        </output>
                      </div>
                      <input
                        class="v2vc-range"
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        aria-label="共享电脑声音音量"
                        :style="{ '--v2vc-pct': `${Math.round(call.remoteScreenAudioVolume * 100)}%` }"
                        :value="call.remoteScreenAudioVolume"
                        :disabled="call.remoteScreenAudioMuted"
                        @input="call.setRemoteScreenAudioVolume(Number(($event.target as HTMLInputElement).value))"
                      />
                    </div>

                    <div v-for="control in captureControls" :key="control.key" class="v2vc-sheet-row is-col">
                      <div class="v2vc-sheet-row__text">
                        <span>{{ control.label }}</span>
                        <small>{{ captureStatus(control.key) }}</small>
                      </div>
                      <div class="v2vc-seg">
                        <button
                          v-for="mode in CAPTURE_MODES"
                          :key="mode.value"
                          type="button"
                          class="v2vc-seg__btn"
                          :class="{ 'is-active': call.captureModes[control.key] === mode.value }"
                          :disabled="call.processingBusy || call.inputBusy || !call.canAdjustCapture(control.key)"
                          @click="call.setCaptureProcessing(control.key, mode.value)"
                        >
                          {{ mode.label }}
                        </button>
                      </div>
                    </div>

                    <div class="v2vc-sheet-row">
                      <div class="v2vc-sheet-row__text">
                        <span>人声清晰度增强</span>
                        <small>{{ call.elementPlayback ? '当前使用系统播放' : '仅调整听到的对方声音' }}</small>
                      </div>
                      <button
                        type="button"
                        class="v2vc-switch"
                        :class="{ 'is-on': call.voiceEnhancement && !call.elementPlayback }"
                        role="switch"
                        :aria-checked="call.voiceEnhancement && !call.elementPlayback"
                        @click="call.setVoiceEnhancement(!(call.voiceEnhancement && !call.elementPlayback))"
                      >
                        <span />
                      </button>
                    </div>

                    <div class="v2vc-sheet-row">
                      <div class="v2vc-sheet-row__text">
                        <span>耳返</span>
                        <small>{{ call.muted && call.sidetone ? '闭麦时暂停，开麦后自动恢复' : '建议使用有线耳机，蓝牙可能有延迟' }}</small>
                      </div>
                      <button
                        type="button"
                        class="v2vc-switch"
                        :class="{ 'is-on': call.sidetone }"
                        role="switch"
                        :aria-checked="call.sidetone"
                        @click="call.toggleSidetone()"
                      >
                        <span />
                      </button>
                    </div>

                    <div class="v2vc-sheet-row is-col">
                      <div class="v2vc-sheet-row__text">
                        <span>耳返音色</span>
                        <small>仅调整自己听到的声音</small>
                      </div>
                      <div class="v2vc-seg">
                        <button
                          v-for="t in SIDETONE_TONES"
                          :key="t.value"
                          type="button"
                          class="v2vc-seg__btn"
                          :class="{ 'is-active': call.sidetoneTone === t.value }"
                          :aria-pressed="call.sidetoneTone === t.value"
                          @click="call.setSidetoneTone(t.value)"
                        >
                          {{ t.label }}
                        </button>
                      </div>
                    </div>

                    <div v-if="call.sidetoneTone === 'studio'" class="v2vc-sheet-row is-col">
                      <div class="v2vc-sheet-row__inline">
                        <span>耳返空间感</span>
                        <output class="tabular">{{ Math.round(call.sidetoneSpace * 100) }}%</output>
                      </div>
                      <input
                        class="v2vc-range"
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        aria-label="耳返空间感"
                        :style="{ '--v2vc-pct': `${Math.round(call.sidetoneSpace * 100)}%` }"
                        :disabled="!call.sidetone"
                        :value="call.sidetoneSpace"
                        @input="call.setSidetoneSpace(Number(($event.target as HTMLInputElement).value))"
                      />
                    </div>

                    <div class="v2vc-sheet-row is-col">
                      <div class="v2vc-sheet-row__inline">
                        <span>耳返音量</span>
                        <output class="tabular">{{ Math.round(call.sidetoneVolume * 100) }}%</output>
                      </div>
                      <input
                        class="v2vc-range"
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        aria-label="耳返音量"
                        :style="{ '--v2vc-pct': `${Math.round(call.sidetoneVolume * 100)}%` }"
                        :disabled="!call.sidetone"
                        :value="call.sidetoneVolume"
                        @input="call.setSidetoneVolume(Number(($event.target as HTMLInputElement).value))"
                      />
                    </div>
                  </div>

                  <p v-if="call.processingBusy || call.inputBusy" class="v2vc-sheet__hint" role="status">
                    {{ call.inputBusy ? '正在切换麦克风…' : '正在调整声音…' }}
                  </p>
                  <p v-if="call.processingError" class="v2vc-sheet__err" role="status">{{ call.processingError }}</p>
                </div>
              </section>
            </div>
          </Transition>
          </Teleport>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useVoiceCallStore } from '@/store/voiceCall'
import type { CaptureProcessingKey, CaptureProcessingMode, SidetoneTone } from '@/store/voiceCall'
import type { ScreenFrameRate, ScreenQuality } from '@/composables/useCallScreenShare'
import { useCallScreenFullscreen } from '@/composables/useCallScreenFullscreen'
import { useV2Accent } from '@/v2/composables/useV2Accent'
import V2Avatar from './base/V2Avatar.vue'
import V2Select from './base/V2Select.vue'

const { accent } = useV2Accent()
const call = useVoiceCallStore()
const inputDeviceOptions = computed(() => [
  { label: '自动选择（优先耳机）', value: '', description: '插拔耳机会自动跟随系统切换' },
  ...(call.inputDevices || []).map((device, index) => ({
    label: device.label || `麦克风 ${index + 1}`,
    value: device.deviceId,
  })),
])

onMounted(() => {
  call.bindEvents()
  initMiniPosition()
  document.addEventListener('visibilitychange', recoverSharedScreen)
  window.addEventListener('pageshow', recoverSharedScreen)
  window.addEventListener('resize', handleWindowResize)
})

const minimized = ref(false)
const showSoundSettings = ref(false)
const showShareSettings = ref(false)
const isEnding = ref(false)
const stageTransitionMode = ref<'normal' | 'minimize'>('normal')
let endTimer: ReturnType<typeof setTimeout> | null = null

// 挂断快照：在关闭序列动效期间冻结对方头像/昵称/时长/按钮态，彻底杜绝闪现「? / 未知用户」与按键堆叠
const closingSnapshot = ref({
  nickname: '',
  avatarUrl: '',
  duration: '',
  wasActive: false,
  wasIncoming: false,
  hadInSessionControls: false,
  hadShareBtn: false
})

function captureClosingSnapshot() {
  closingSnapshot.value = {
    nickname: call.peerNickname || closingSnapshot.value.nickname || '',
    avatarUrl: avatarUrl.value || closingSnapshot.value.avatarUrl || '',
    duration: isActive.value ? durationText.value : '',
    wasActive: isActive.value,
    wasIncoming: isIncoming.value,
    hadInSessionControls: inSessionControls.value,
    hadShareBtn: !!(call.isActive && call.screenShareSupported && !call.remoteScreenStream)
  }
}

function triggerGracefulClose() {
  if (isEnding.value) return
  showSoundSettings.value = false
  showShareSettings.value = false
  stageTransitionMode.value = 'normal'
  isEnding.value = true
  if (endTimer) clearTimeout(endTimer)
  endTimer = setTimeout(() => {
    isEnding.value = false
    minimized.value = false
    endTimer = null
  }, 340)
}

// 可拖拽 + 贴边吸附悬浮胶囊位置状态
const MINI_POS_STORAGE_KEY = 'v2vc_mini_pos_v1'
const MINI_MARGIN = 14
const MINI_FALLBACK_W = 248
const MINI_FALLBACK_H = 52
const miniRef = ref<HTMLElement | null>(null)
const miniX = ref(20)
const miniY = ref(16)
const miniSide = ref<'left' | 'right'>('right')
const isDraggingMini = ref(false)
const isSnappingMini = ref(false)
let dragPointerId: number | null = null
let dragStartClientX = 0
let dragStartClientY = 0
let dragOriginX = 0
let dragOriginY = 0
let dragMoved = false
let suppressNextExpandClick = false

const showMini = computed(() => (call.isBusy || isEnding.value) && minimized.value)
const showFullStage = computed(() => (call.isBusy || isEnding.value) && !minimized.value)

function getMiniSize() {
  const el = miniRef.value
  return {
    w: el && el.offsetWidth > 40 ? el.offsetWidth : MINI_FALLBACK_W,
    h: el && el.offsetHeight > 20 ? el.offsetHeight : MINI_FALLBACK_H
  }
}

function clampMiniPosition(x: number, y: number) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const { w, h } = getMiniSize()
  const maxX = Math.max(MINI_MARGIN, vw - w - MINI_MARGIN)
  const maxY = Math.max(MINI_MARGIN, vh - h - MINI_MARGIN)
  return {
    x: Math.min(maxX, Math.max(MINI_MARGIN, x)),
    y: Math.min(maxY, Math.max(MINI_MARGIN, y))
  }
}

function initMiniPosition() {
  if (typeof window === 'undefined') return
  const vw = window.innerWidth
  const vh = window.innerHeight
  let side: 'left' | 'right' = 'right'
  let y = 16
  try {
    const raw = localStorage.getItem(MINI_POS_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed?.side === 'left' || parsed?.side === 'right') side = parsed.side
      if (typeof parsed?.yRatio === 'number' && Number.isFinite(parsed.yRatio)) {
        y = Math.round(parsed.yRatio * vh)
      }
    }
  } catch { /* ignore */ }
  miniSide.value = side
  const rawX = side === 'left' ? MINI_MARGIN : vw - MINI_FALLBACK_W - MINI_MARGIN
  const clamped = clampMiniPosition(rawX, y)
  miniX.value = clamped.x
  miniY.value = clamped.y
}

function saveMiniPosition() {
  if (typeof window === 'undefined') return
  try {
    const yRatio = window.innerHeight > 0 ? miniY.value / window.innerHeight : 0.03
    localStorage.setItem(MINI_POS_STORAGE_KEY, JSON.stringify({ side: miniSide.value, yRatio }))
  } catch { /* ignore */ }
}

function handleWindowResize() {
  const vw = window.innerWidth
  const { w } = getMiniSize()
  const targetX = miniSide.value === 'left' ? MINI_MARGIN : vw - w - MINI_MARGIN
  const clamped = clampMiniPosition(targetX, miniY.value)
  miniX.value = clamped.x
  miniY.value = clamped.y
}

function onMiniPointerDown(e: PointerEvent) {
  if (e.button !== 0 && e.pointerType === 'mouse') return
  const target = e.target as HTMLElement | null
  if (target?.closest('.v2vc-mini__end')) return
  dragPointerId = e.pointerId
  dragStartClientX = e.clientX
  dragStartClientY = e.clientY
  dragOriginX = miniX.value
  dragOriginY = miniY.value
  dragMoved = false
  isSnappingMini.value = false
}

function onMiniPointerMove(e: PointerEvent) {
  if (dragPointerId === null || e.pointerId !== dragPointerId) return
  const dx = e.clientX - dragStartClientX
  const dy = e.clientY - dragStartClientY
  if (!dragMoved && Math.hypot(dx, dy) >= 6) {
    dragMoved = true
    isDraggingMini.value = true
    try {
      miniRef.value?.setPointerCapture(e.pointerId)
    } catch { /* ignore */ }
  }
  if (!dragMoved) return
  const next = clampMiniPosition(dragOriginX + dx, dragOriginY + dy)
  miniX.value = next.x
  miniY.value = next.y
}

function onMiniPointerUp(e: PointerEvent) {
  if (dragPointerId === null || e.pointerId !== dragPointerId) return
  dragPointerId = null
  if (dragMoved) {
    try {
      if (miniRef.value?.hasPointerCapture(e.pointerId)) {
        miniRef.value.releasePointerCapture(e.pointerId)
      }
    } catch { /* ignore */ }
    suppressNextExpandClick = true
    window.setTimeout(() => { suppressNextExpandClick = false }, 120)
    isDraggingMini.value = false
    const vw = window.innerWidth
    const { w } = getMiniSize()
    const centerX = miniX.value + w / 2
    const nextSide: 'left' | 'right' = centerX < vw / 2 ? 'left' : 'right'
    miniSide.value = nextSide
    const snapX = nextSide === 'left' ? MINI_MARGIN : vw - w - MINI_MARGIN
    const clamped = clampMiniPosition(snapX, miniY.value)
    isSnappingMini.value = true
    miniX.value = clamped.x
    miniY.value = clamped.y
    saveMiniPosition()
    window.setTimeout(() => { isSnappingMini.value = false }, 380)
  } else {
    isDraggingMini.value = false
  }
}

function onMiniMainClick() {
  if (suppressNextExpandClick || isEnding.value) return
  expand()
}

const miniStyle = computed(() => ({
  left: `${miniX.value}px`,
  top: `${miniY.value}px`
}))

// 计算主舞台中心 -> 胶囊真实坐标的形变向量，让缩小与展开沿真实路径衔接
const stageMorphVars = computed(() => {
  if (typeof window === 'undefined') {
    return { '--v2vc-morph-x': '0px', '--v2vc-morph-y': '-24px' }
  }
  const { w, h } = getMiniSize()
  const pillCx = miniX.value + w / 2
  const pillCy = miniY.value + h / 2
  const dx = Math.round((pillCx - window.innerWidth / 2) * 0.62)
  const dy = Math.round((pillCy - window.innerHeight / 2) * 0.62)
  return {
    '--v2vc-morph-x': `${dx}px`,
    '--v2vc-morph-y': `${dy}px`
  }
})

const captureControls: { key: CaptureProcessingKey; label: string }[] = [
  { key: 'noiseSuppression', label: '自动降噪' },
  { key: 'echoCancellation', label: '回声消除' },
  { key: 'autoGainControl', label: '自动麦克风音量' }
]

const CAPTURE_MODES: { value: CaptureProcessingMode; label: string }[] = [
  { value: 'default', label: '默认' },
  { value: 'on', label: '开启' },
  { value: 'off', label: '关闭' }
]

const QUALITY_OPTIONS: { value: ScreenQuality; label: string }[] = [
  { value: '720p', label: '720p' },
  { value: '1080p', label: '1080p' },
  { value: 'source', label: '原画' }
]

const FPS_OPTIONS: { value: ScreenFrameRate; label: string }[] = [
  { value: 15, label: '15 FPS' },
  { value: 30, label: '30 FPS' },
  { value: 60, label: '60 FPS' }
]

const SIDETONE_TONES: { value: SidetoneTone; label: string }[] = [
  { value: 'natural', label: '原声' },
  { value: 'warm', label: '温暖' },
  { value: 'studio', label: '唱歌' }
]

const captureStatus = (key: CaptureProcessingKey) => {
  const enabled = call.captureSettings[key]
  return typeof enabled === 'boolean' ? (enabled ? '已开启' : '已关闭') : '系统管理'
}

// 音频电平 60fps 阻尼平滑插值（声明置于 immediate watch 之前，避免初始化前访问）
const smoothLocalLevel = ref(0)
const smoothRemoteLevel = ref(0)
let levelRafId: number | null = null

function tickSmoothLevels() {
  const targetLocal = call.muted ? 0 : Math.max(0, Math.min(1, call.localLevel || 0))
  const targetRemote = call.remoteLevelVisible ? Math.max(0, Math.min(1, call.remoteLevel || 0)) : 0
  const localAlpha = targetLocal > smoothLocalLevel.value ? 0.36 : 0.16
  const remoteAlpha = targetRemote > smoothRemoteLevel.value ? 0.34 : 0.14
  smoothLocalLevel.value += (targetLocal - smoothLocalLevel.value) * localAlpha
  smoothRemoteLevel.value += (targetRemote - smoothRemoteLevel.value) * remoteAlpha
  if (smoothLocalLevel.value < 0.004) smoothLocalLevel.value = 0
  if (smoothRemoteLevel.value < 0.004) smoothRemoteLevel.value = 0
  levelRafId = window.requestAnimationFrame(tickSmoothLevels)
}

function startLevelLoop() {
  if (levelRafId !== null || typeof window === 'undefined') return
  levelRafId = window.requestAnimationFrame(tickSmoothLevels)
}

function stopLevelLoop() {
  if (levelRafId !== null) {
    window.cancelAnimationFrame(levelRafId)
    levelRafId = null
  }
  smoothLocalLevel.value = 0
  smoothRemoteLevel.value = 0
}

// 通话计时
const elapsed = ref(0)
let ticker: ReturnType<typeof setInterval> | null = null

watch(
  () => call.state,
  s => {
    if (ticker) {
      clearInterval(ticker)
      ticker = null
    }
    if (s === 'active') {
      startLevelLoop()
      const base = call.startedAt || Date.now()
      elapsed.value = Math.floor((Date.now() - base) / 1000)
      ticker = setInterval(() => {
        elapsed.value = Math.floor((Date.now() - base) / 1000)
      }, 1000)
    } else {
      stopLevelLoop()
      elapsed.value = 0
      showSoundSettings.value = false
      showShareSettings.value = false
    }
    if (!call.isBusy || s === 'ringing') {
      if (!isEnding.value) {
        minimized.value = false
        stageTransitionMode.value = 'normal'
      }
    }
  },
  { immediate: true }
)

onUnmounted(() => {
  stopLevelLoop()
  if (ticker) clearInterval(ticker)
  if (endTimer) clearTimeout(endTimer)
  document.removeEventListener('visibilitychange', recoverSharedScreen)
  window.removeEventListener('pageshow', recoverSharedScreen)
  window.removeEventListener('resize', handleWindowResize)
})

watch(
  () => [call.isBusy, call.peerNickname, call.peerAvatar, call.state] as const,
  ([busy, , ,], prev) => {
    if (busy) {
      if (endTimer) {
        clearTimeout(endTimer)
        endTimer = null
      }
      isEnding.value = false
      captureClosingSnapshot()
    } else if (prev && prev[0] && !isEnding.value) {
      // 对方挂断或外部结束：同样沿用快照执行序列退场动效
      triggerGracefulClose()
    }
  }
)

const isActive = computed(() => call.state === 'active')
const isIncoming = computed(() => call.state === 'ringing')
const inSessionControls = computed(() => call.state === 'active' || call.state === 'connecting' || call.state === 'recovering')
const canMinimize = computed(() => call.isBusy && call.state !== 'ringing')

const effectiveActive = computed(() => (isEnding.value ? closingSnapshot.value.wasActive : isActive.value))
const effectiveIncoming = computed(() => (isEnding.value ? closingSnapshot.value.wasIncoming : isIncoming.value))
const effectiveInSessionControls = computed(() =>
  isEnding.value ? closingSnapshot.value.hadInSessionControls : inSessionControls.value
)
const effectiveShowShare = computed(() =>
  isEnding.value
    ? closingSnapshot.value.hadShareBtn
    : !!(call.isActive && call.screenShareSupported && !call.remoteScreenStream)
)
const displayNickname = computed(() =>
  isEnding.value ? closingSnapshot.value.nickname : (call.peerNickname || '')
)
const displayAvatarUrl = computed(() =>
  isEnding.value ? closingSnapshot.value.avatarUrl : avatarUrl.value
)
const displayEndText = computed(() =>
  closingSnapshot.value.duration ? `通话已结束 · ${closingSnapshot.value.duration}` : '通话已结束'
)

const durationText = computed(() => {
  const s = elapsed.value
  const m = Math.floor(s / 60)
  const sec = s % 60
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
})

const statusText = computed(() => {
  switch (call.state) {
    case 'calling': return '正在呼叫'
    case 'ringing': return '邀请你语音通话'
    case 'connecting': return '正在建立连接'
    case 'recovering': return '正在恢复通话'
    case 'active': return durationText.value
    default: return ''
  }
})

const remoteGainPct = computed(() => {
  const raw = Number(call.remoteGainValue)
  const v = Number.isFinite(raw) ? Math.max(0, Math.min(5, raw)) : 1
  return Math.round((v / 5) * 100)
})

const speakWashStyle = computed(() => {
  const lv = smoothRemoteLevel.value
  const speaking = Math.min(1, lv * 1.45)
  return {
    transform: `scale(${(0.92 + speaking * 0.42).toFixed(3)})`,
    opacity: (0.14 + speaking * 0.62).toFixed(3)
  }
})

const speakRingStyle = computed(() => {
  const lv = smoothRemoteLevel.value
  const speaking = Math.min(1, lv * 1.55)
  return {
    transform: `scale(${(0.96 + speaking * 0.24).toFixed(3)})`,
    opacity: (0.18 + speaking * 0.68).toFixed(3)
  }
})

const avatarFrameStyle = computed(() => {
  if (!isActive.value) return undefined
  const micro = Math.min(0.032, smoothRemoteLevel.value * 0.036)
  return {
    transform: `scale(${(0.92 + micro).toFixed(3)})`
  }
})

const BAR_PATTERN = [0.52, 0.86, 1, 0.84, 0.54]
const barScale = (index: number, level: number) => {
  const shaped = Math.max(0, Math.min(1, level)) * (BAR_PATTERN[index - 1] ?? 0.7)
  return Math.min(1, 0.18 + shaped * 0.88)
}

const miniBarScale = (index: number) => {
  const lv = Math.max(smoothRemoteLevel.value, smoothLocalLevel.value)
  const weights = [0.65, 1, 0.75]
  return Math.min(1, 0.25 + lv * (weights[index - 1] ?? 0.7) * 0.85)
}

const avatarUrl = computed(() => {
  const avatar = call.peerAvatar
  if (!avatar) return ''
  return /^(https?:|blob:|data:)/i.test(avatar) ? avatar : (import.meta.env.VITE_SERVER_URL || '') + avatar
})

// 屏幕共享视频与音频播放
const screenVideo = ref<HTMLVideoElement | null>(null)
const screenStage = ref<HTMLElement | null>(null)
const screenContent = ref<HTMLElement | null>(null)
const screenAudioElement = ref<HTMLAudioElement | null>(null)
const screenWaiting = ref(true)
const screenPlayBlocked = ref(false)
const screenAudioBlocked = ref(false)
const { screenExpanded, screenLandscape, screenFill, closeScreenFullscreen, toggleScreenFullscreen, toggleLandscape }
  = useCallScreenFullscreen(screenStage)
const screenDimensions = ref('')
const screenSharing = computed(() => call.screenSharePhase === 'sharing')
const screenStarting = computed(() => call.screenSharePhase === 'choosing' || call.screenSharePhase === 'waiting')
const screenSharingLabel = computed(() => {
  if (screenSharing.value) return '共享设置'
  if (screenStarting.value) return '取消共享'
  return '屏幕共享'
})

function updateScreenDimensions() {
  const video = screenVideo.value
  if (!video || !video.videoWidth || !video.videoHeight) {
    screenDimensions.value = ''
    return
  }
  screenDimensions.value = `${video.videoWidth}×${video.videoHeight}`
}

async function playSharedScreen() {
  const video = screenVideo.value
  const stream = call.remoteScreenStream
  if (!video || !stream || video.srcObject !== stream) return
  try {
    await video.play()
    if (screenVideo.value === video && video.srcObject === stream) screenPlayBlocked.value = false
  } catch (error) {
    if (screenVideo.value === video && video.srcObject === stream && (error as DOMException)?.name !== 'AbortError') {
      screenPlayBlocked.value = true
    }
  }
}

watch(
  [screenVideo, () => call.remoteScreenStream],
  ([video, stream], _, onCleanup) => {
    if (!video || !stream) return
    screenWaiting.value = true
    screenDimensions.value = ''
    screenPlayBlocked.value = false
    video.muted = true
    video.srcObject = stream
    const track = stream.getVideoTracks()[0]
    const waitForFrames = () => { screenWaiting.value = true }
    track?.addEventListener('mute', waitForFrames)
    track?.addEventListener('unmute', recoverSharedScreen)
    onCleanup(() => {
      track?.removeEventListener('mute', waitForFrames)
      track?.removeEventListener('unmute', recoverSharedScreen)
      if (video.srcObject === stream) video.srcObject = null
    })
    void playSharedScreen()
  },
  { flush: 'post' }
)

async function playSharedAudio() {
  const audio = screenAudioElement.value
  const stream = call.remoteScreenAudioStream
  if (!audio || !stream || audio.srcObject !== stream || call.remoteScreenAudioMuted) return
  try {
    await audio.play()
    screenAudioBlocked.value = false
  } catch (error) {
    if ((error as DOMException)?.name !== 'AbortError') screenAudioBlocked.value = true
  }
}

watch(
  [screenAudioElement, () => call.remoteScreenAudioStream],
  ([audio, stream], _, onCleanup) => {
    if (!audio) return
    audio.muted = call.remoteScreenAudioMuted || call.remoteScreenWebAudioActive || call.remoteScreenAudioVolume === 0
    audio.volume = Math.max(0, Math.min(1, call.remoteScreenAudioVolume))
    audio.srcObject = stream
    screenAudioBlocked.value = false
    if (stream) void playSharedAudio()
    onCleanup(() => {
      if (audio.srcObject === stream) audio.srcObject = null
    })
  },
  { flush: 'post' }
)

watch(
  [
    () => call.remoteScreenAudioMuted,
    () => call.remoteScreenWebAudioActive,
    () => call.remoteScreenAudioVolume,
  ],
  ([muted, webAudioActive, volume]) => {
    const audio = screenAudioElement.value
    if (!audio) return
    audio.muted = muted || webAudioActive || volume === 0
    audio.volume = Math.max(0, Math.min(1, volume))
    if (webAudioActive) screenAudioBlocked.value = false
    if (!muted && audio.srcObject) void playSharedAudio()
  },
)

watch(() => call.remoteScreenStream, stream => {
  closeScreenFullscreen()
  showShareSettings.value = false
  if (stream) expand()
})

function recoverSharedScreen() {
  if (document.visibilityState !== 'visible') return
  void playSharedScreen()
  void playSharedAudio()
}

async function startScreenShare() {
  showShareSettings.value = false
  await call.startScreenShare()
}

function minimize() {
  if (!canMinimize.value || isEnding.value) return
  showSoundSettings.value = false
  showShareSettings.value = false
  stageTransitionMode.value = 'minimize'
  handleWindowResize()
  minimized.value = true
  void nextTick(() => handleWindowResize())
}

function expand() {
  if (isEnding.value) return
  stageTransitionMode.value = 'minimize'
  minimized.value = false
  window.setTimeout(() => {
    if (!minimized.value) stageTransitionMode.value = 'normal'
  }, 360)
}

function finishCallWithTransition(action: () => void) {
  if (isEnding.value) return
  captureClosingSnapshot()
  triggerGracefulClose()
  action()
}

function handleEndCall() {
  finishCallWithTransition(() => call.endCall())
}

function handleDeclineCall() {
  finishCallWithTransition(() => call.declineCall())
}
</script>

<style scoped lang="scss">
// 通话异常轻提示
.v2vc-toast {
  position: fixed;
  left: 50%;
  bottom: 92px;
  transform: translateX(-50%);
  z-index: 1200;
  max-width: min(360px, calc(100vw - 32px));
  padding: 9px 10px 9px 14px;
  border-radius: 14px;
  background: var(--v2-bg-surface);
  border: 1px solid var(--v2-line-strong);
  box-shadow: var(--v2-shadow-popover);
  color: var(--v2-ink-1);
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.v2vc-toast__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--v2-danger);
  flex-shrink: 0;
}

.v2vc-toast__text {
  min-width: 0;
  line-height: 1.45;
}

.v2vc-toast__close {
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;

  svg { width: 14px; height: 14px; }
  &:hover { background: var(--v2-bg-hover); color: var(--v2-ink-1); }
}

// 1. 可自由拖拽与自动贴边吸附的悬浮通话胶囊
.v2vc-mini {
  position: fixed;
  z-index: 1120;
  height: 52px;
  padding: 5px 7px 5px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--v2-bg-surface) 95%, transparent);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 1px solid var(--v2-line-strong);
  box-shadow: var(--v2-shadow-popover);
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100vw - 24px);
  cursor: grab;
  touch-action: none;
  user-select: none;
  transition: transform 180ms cubic-bezier(0.22, 1.1, 0.36, 1), box-shadow 180ms ease;

  &.is-dragging {
    cursor: grabbing;
    transform: scale(1.03);
    transition: transform 120ms ease;
  }

  &.is-snapping {
    transition:
      left 360ms cubic-bezier(0.22, 1.15, 0.36, 1),
      top 360ms cubic-bezier(0.22, 1.15, 0.36, 1),
      transform 180ms ease;
  }

  &.is-ending {
    opacity: 0.72;
    transform: scale(0.94);
    pointer-events: none;
  }
}

.v2vc-mini__grip {
  display: grid;
  grid-template-columns: repeat(2, 3px);
  gap: 3px;
  padding: 0 2px 0 3px;
  opacity: 0.32;
  flex-shrink: 0;

  i {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--v2-ink-2);
  }
}

.v2vc-mini__main {
  border: none;
  border-radius: 999px;
  background: transparent;
  padding: 2px 6px 2px 2px;
  display: flex;
  align-items: center;
  gap: 9px;
  cursor: inherit;
  color: var(--v2-ink-1);
  text-align: left;
  min-width: 0;
  transition: background-color 140ms ease;

  &:hover {
    background: var(--v2-bg-hover);
  }
}

.v2vc-mini__av {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
}

.v2vc-mini__dot {
  position: absolute;
  right: -1px;
  bottom: -1px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--v2-ochre);
  border: 2px solid var(--v2-bg-surface);

  &.is-live {
    background: var(--v2-sage);
  }
}

.v2vc-mini__info {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  max-width: 136px;

  strong {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.25;
    color: var(--v2-ink-1);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.v2vc-mini__sub {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  line-height: 1.25;
  color: var(--v2-sage);
  white-space: nowrap;

  span {
    white-space: nowrap;
  }
}

.v2vc-mini-bars {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 10px;

  i {
    width: 2px;
    height: 100%;
    border-radius: 99px;
    background: var(--v2-sage);
    transition: transform 80ms linear;
  }
}

.v2vc-mini__expand {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  color: var(--v2-ink-3);
  display: grid;
  place-items: center;
  flex-shrink: 0;

  svg { width: 14px; height: 14px; }
}

.v2vc-mini__end {
  width: 38px;
  height: 38px;
  border: none;
  border-radius: 50%;
  background: var(--v2-danger);
  color: #FAF8F4;
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: transform 150ms cubic-bezier(0.22, 1.15, 0.36, 1), filter 140ms ease;

  svg { width: 17px; height: 17px; }
  &:hover { filter: brightness(0.93); }
  &:active { transform: scale(0.9); }
}

// 2. 主舞台背景遮罩（桌面居中剧场卡 / 手机全屏）
.v2vc-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  background: rgba(20, 18, 15, 0.38);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.v2vc-shell {
  position: relative;
  width: 420px;
  max-width: 100%;
  height: 556px;
  max-height: min(86vh, 680px);
  border-radius: 26px;
  background: var(--v2-bg-canvas);
  border: 1px solid var(--v2-line-strong);
  box-shadow: var(--v2-shadow-popover);
  color: var(--v2-ink-1);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  // 固定稳态高度（避免接通瞬间 min-height 回流卡顿），仅屏幕共享切宽时平滑过渡
  transition: width 360ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 280ms ease;

  &.is-screen {
    width: min(920px, 92vw);
    height: min(82vh, 660px);
  }
}

.v2vc-top {
  height: 56px;
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.v2vc-top-btn {
  width: 34px;
  height: 34px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--v2-ink-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, transform 150ms ease;

  svg { width: 18px; height: 18px; }
  &:hover,
  &.is-active { background: var(--v2-bg-hover); color: var(--v2-ink-1); }
  &:active { transform: scale(0.92); }
}

.v2vc-top-spacer {
  width: 34px;
  height: 34px;
}

.v2vc-top-badge {
  height: 26px;
  padding: 0 11px;
  border-radius: 999px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.v2vc-top-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--v2-ink-3);
  transition: background-color 240ms ease;

  &.is-live { background: var(--v2-sage); }
  &.is-warn { background: var(--v2-ochre); }
}

// 主舞台正文（头像自然落于顶栏之下靠上视觉黄金区，永不因接通展开声音面板而垂直跳动卡顿）
.v2vc-body {
  flex: 1;
  min-height: 0;
  padding: 20px 24px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 18px;
  overflow-y: auto;

  &.is-screen {
    padding: 4px 18px 10px;
  }
}

.v2vc-hero {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  transition: transform 360ms cubic-bezier(0.22, 1, 0.36, 1);
}

// 固定 124px 容器避免接通时 width/height 触发布局回流卡顿，全部交由 GPU transform 丝滑衔接
.v2vc-av-stage {
  position: relative;
  width: 124px;
  height: 124px;
  display: grid;
  place-items: center;
  margin-bottom: 10px;
}

.v2vc-radar-group,
.v2vc-speak-aura {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: none;
}

// 对方说话时的温润纸感水彩晕染 + 细线同心轮廓（纯 GPU transform/opacity，120fps 零卡顿）
.v2vc-speak-wash {
  position: absolute;
  width: 96px;
  height: 96px;
  border-radius: 32px;
  background: radial-gradient(
    circle,
    color-mix(in srgb, var(--v2-accent) 22%, transparent) 0%,
    color-mix(in srgb, var(--v2-accent) 9%, transparent) 58%,
    transparent 100%
  );
  will-change: transform, opacity;
}

.v2vc-speak-ring {
  position: absolute;
  width: 94px;
  height: 94px;
  border-radius: 31px;
  border: 1.5px solid color-mix(in srgb, var(--v2-accent) 44%, transparent);
  will-change: transform, opacity;
}

.v2vc-radar {
  position: absolute;
  width: 106px;
  height: 106px;
  border-radius: 34px;
  border: 1px solid var(--v2-line-strong);
  opacity: 0;
  pointer-events: none;
  animation: v2vc-radar-out 2.4s cubic-bezier(0.22, 1, 0.36, 1) infinite;

  &.is-r2 {
    animation-delay: 1.2s;
  }
}

@keyframes v2vc-radar-out {
  0% { transform: scale(1); opacity: 0.65; }
  100% { transform: scale(1.44); opacity: 0; }
}

.v2vc-radar-fade-enter-active,
.v2vc-radar-fade-leave-active {
  transition: opacity 280ms ease, transform 280ms ease;
}

.v2vc-radar-fade-enter-from,
.v2vc-radar-fade-leave-to {
  opacity: 0;
  transform: scale(0.9);
}

.v2vc-av-frame {
  position: relative;
  z-index: 2;
  padding: 0;
  border-radius: 32px;
  background: transparent;
  border: none;
  transform: scale(1);
  will-change: transform;
  transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1);

  &.is-active {
    transform: scale(0.82);
  }
}

.v2vc-name {
  margin: 2px 0 0;
  font-family: var(--v2-font-sans);
  font-size: 21px;
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.3;
  color: var(--v2-ink-1);
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

// 状态胶囊丝滑形变槽
.v2vc-status-slot {
  margin-top: 8px;
  min-height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.v2vc-status-pill {
  height: 28px;
  padding: 0 13px;
  border-radius: 999px;
  background: var(--v2-bg-pill);
  color: var(--v2-ink-2);
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 7px;

  &.is-live {
    background: var(--v2-sage-soft);
    color: var(--v2-sage);
    font-weight: 600;
  }

  &.is-ending {
    background: var(--v2-danger-soft);
    color: var(--v2-danger);
  }
}

.v2vc-pill-bars {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 11px;
  margin-left: 2px;

  i {
    width: 2px;
    height: 100%;
    border-radius: 99px;
    background: currentColor;
    transition: transform 80ms linear;
  }
}

.v2vc-live-dot {
  width: 6.5px;
  height: 6.5px;
  border-radius: 50%;
  background: var(--v2-sage);
  animation: v2vc-live-breathe 2s ease-in-out infinite;
}

@keyframes v2vc-live-breathe {
  0%, 100% { transform: scale(1); opacity: 0.75; }
  50% { transform: scale(1.3); opacity: 1; }
}

.v2vc-wait-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;

  i {
    width: 3.5px;
    height: 3.5px;
    border-radius: 50%;
    background: currentColor;
    animation: v2vc-wait-wave 1.15s ease-in-out infinite;

    &:nth-child(2) { animation-delay: 150ms; }
    &:nth-child(3) { animation-delay: 300ms; }
  }
}

@keyframes v2vc-wait-wave {
  0%, 60%, 100% { transform: translateY(0); opacity: 0.4; }
  30% { transform: translateY(-3px); opacity: 1; }
}

.v2vc-status-swap-enter-active,
.v2vc-status-swap-leave-active {
  transition: opacity 200ms ease, transform 260ms cubic-bezier(0.22, 1.15, 0.36, 1);
}

.v2vc-status-swap-enter-from {
  opacity: 0;
  transform: translate3d(0, 7px, 0) scale(0.92);
}

.v2vc-status-swap-leave-to {
  opacity: 0;
  transform: translate3d(0, -7px, 0) scale(0.92);
}

.v2vc-sub-note {
  margin-top: 8px;
  font-size: 12px;
  color: var(--v2-accent-ink);

  &.is-err { color: var(--v2-danger); }
}

.v2vc-error {
  width: 100%;
  padding: 8px 10px 8px 12px;
  border-radius: 12px;
  background: var(--v2-danger-soft);
  color: var(--v2-danger);
  font-size: 12.5px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.v2vc-error__close {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: currentColor;
  display: grid;
  place-items: center;
  cursor: pointer;

  svg { width: 14px; height: 14px; }
}

.v2vc-resume-btn {
  height: 34px;
  padding: 0 16px;
  border: none;
  border-radius: 999px;
  background: var(--v2-accent);
  color: var(--v2-ink-on-accent);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}

// 接通后纯 GPU 丝滑淡入（不触碰 height/grid-template-rows，彻底杜绝接通瞬间布局回流卡顿）
.v2vc-console-morph {
  width: 100%;
  max-width: 316px;
  margin-top: 6px;
  opacity: 0;
  transform: translate3d(0, 16px, 0) scale(0.96);
  pointer-events: none;
  will-change: transform, opacity;
  transition:
    opacity 320ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 420ms cubic-bezier(0.22, 1, 0.36, 1);

  &.is-open {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale(1);
    pointer-events: auto;
  }
}

.v2vc-console {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.v2vc-meters {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.v2vc-meter-chip {
  height: 38px;
  padding: 0 13px;
  border-radius: 12px;
  background: var(--v2-bg-elevated);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  transition: opacity 180ms ease;

  &.is-idle { opacity: 0.48; }
}

.v2vc-meter__lbl {
  font-size: 12px;
  font-weight: 500;
  color: var(--v2-ink-2);
  white-space: nowrap;
  flex-shrink: 0;
}

.v2vc-meter__bars {
  height: 16px;
  display: inline-flex;
  align-items: center;
  gap: 3px;

  i {
    width: 3px;
    height: 100%;
    border-radius: 99px;
    background: var(--v2-accent);
    will-change: transform;
  }

  &.is-muted i {
    background: var(--v2-ink-3);
    opacity: 0.35;
  }
}

.v2vc-gain {
  height: 40px;
  padding: 0 13px;
  border-radius: 12px;
  background: var(--v2-bg-elevated);
  display: flex;
  align-items: center;
  gap: 10px;
}

.v2vc-gain__ic {
  width: 16px;
  height: 16px;
  color: var(--v2-ink-3);
  flex-shrink: 0;
}

// 手绘纯净纸感滑块（彻底告别原生丑大黑圆点与锯齿轨）
.v2vc-range {
  --v2vc-pct: 20%;
  -webkit-appearance: none;
  appearance: none;
  flex: 1;
  min-width: 0;
  height: 4px;
  border-radius: 999px;
  background: linear-gradient(
    to right,
    var(--v2-accent) 0%,
    var(--v2-accent) var(--v2vc-pct),
    var(--v2-line-strong) var(--v2vc-pct),
    var(--v2-line-strong) 100%
  );
  cursor: pointer;
  outline: none;

  &::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--v2-bg-canvas);
    border: 2px solid var(--v2-accent);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
    transition: transform 140ms cubic-bezier(0.22, 1.15, 0.36, 1);
  }

  &::-moz-range-thumb {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--v2-bg-canvas);
    border: 2px solid var(--v2-accent);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
    transition: transform 140ms cubic-bezier(0.22, 1.15, 0.36, 1);
  }

  &:active:not(:disabled)::-webkit-slider-thumb {
    transform: scale(1.18);
  }

  &:active:not(:disabled)::-moz-range-thumb {
    transform: scale(1.18);
  }

  &:disabled {
    opacity: 0.38;
    cursor: not-allowed;
  }
}

.v2vc-gain__val {
  font-size: 12px;
  font-weight: 500;
  color: var(--v2-ink-2);
  min-width: 34px;
  text-align: right;
  white-space: nowrap;
  flex-shrink: 0;
}

.v2vc-device-line {
  font-size: 11px;
  color: var(--v2-ink-3);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

// 远程屏幕共享舞台
.v2vc-screen {
  position: relative;
  width: 100%;
  flex: 1;
  min-height: 280px;
  border-radius: 16px;
  background: #12110F;
  overflow: hidden;
  display: grid;
  place-items: center;

  video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }

  &.is-expanded {
    position: fixed;
    inset: 0;
    z-index: 1200;
    width: 100%;
    height: 100%;
    min-height: 0;
    border-radius: 0;
  }

  &.is-filling video { object-fit: cover; }

  @media (orientation: portrait) {
    &.is-expanded.is-landscape > .v2vc-screen__content {
      inset: 50% auto auto 50%;
      width: 100vh;
      height: 100vw;
      width: 100dvh;
      height: 100dvw;
      transform: translate(-50%, -50%) rotate(90deg);
    }
  }
}

.v2vc-screen__content {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  overflow: hidden;
}

.v2vc-screen__audio { display: none; }

.v2vc-screen__hint {
  position: absolute;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(20, 18, 15, 0.72);
  color: #FAF8F4;
  font-size: 12.5px;
}

.v2vc-screen__meta {
  position: absolute;
  top: 12px;
  left: 12px;
  padding: 5px 10px;
  border-radius: 999px;
  background: rgba(20, 18, 15, 0.65);
  color: #FAF8F4;
  font-size: 11.5px;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.v2vc-screen__bar {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.v2vc-screen__pill {
  height: 30px;
  padding: 0 11px;
  border: 1px solid rgba(250, 248, 244, 0.16);
  border-radius: 999px;
  background: rgba(20, 18, 15, 0.72);
  color: #FAF8F4;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;

  &:hover { background: rgba(40, 36, 32, 0.88); }
}

.v2vc-screen__play {
  position: absolute;
  z-index: 3;
}

.v2vc-screen-peer {
  display: flex;
  align-items: center;
  gap: 10px;
  white-space: nowrap;

  strong {
    font-size: 14.5px;
    font-weight: 600;
    color: var(--v2-ink-1);
    white-space: nowrap;
  }
}

// 底部控制区（彻底去除多余外框容器，按钮直接通透落于舞台，所有文字严禁换行）
.v2vc-foot {
  padding: 12px 18px calc(26px + env(safe-area-inset-bottom, 0px));
  display: flex;
  justify-content: center;
  flex-shrink: 0;
}

.v2vc-dock {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  padding: 0;
  border-radius: 0;
  background: transparent;
  border: none;
  max-width: 100%;
  transition: gap 320ms cubic-bezier(0.22, 1, 0.36, 1);

  &.is-incoming {
    gap: 64px;
  }

  // 挂断反向错峰退场序列（各按钮原位依次轻盈缩收淡出，绝不堆叠错位）
  &.is-ending {
    pointer-events: none;

    .v2vc-ctrl {
      opacity: 0;
      transform: translate3d(0, 12px, 0) scale(0.84);
      transition:
        opacity 200ms cubic-bezier(0.32, 0.72, 0, 1) var(--ctrl-out-delay, 0ms),
        transform 240ms cubic-bezier(0.32, 0.72, 0, 1) var(--ctrl-out-delay, 0ms);
    }
  }
}

.v2vc-ctrl {
  min-width: 58px;
  padding: 2px 2px;
  border: none;
  border-radius: 16px;
  background: transparent;
  color: var(--v2-ink-2);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
  transition: color 150ms ease, transform 160ms cubic-bezier(0.22, 1.15, 0.36, 1);

  > span:last-child {
    white-space: nowrap;
    line-height: 1.25;
  }

  &:active:not(:disabled) {
    transform: scale(0.91);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  &.is-lg {
    min-width: 68px;
    gap: 9px;
    font-size: 12.5px;

    .v2vc-ctrl__ic {
      width: 62px;
      height: 62px;
      border-radius: 50%;

      svg { width: 24px; height: 24px; }
    }
  }

  &.is-on {
    color: var(--v2-ink-1);

    .v2vc-ctrl__ic {
      background: var(--v2-accent);
      color: var(--v2-ink-on-accent);
    }
  }

  &.is-accept {
    color: var(--v2-sage);

    .v2vc-ctrl__ic {
      background: var(--v2-sage);
      color: #FFFFFF;
    }

    &:hover .v2vc-ctrl__ic {
      filter: brightness(0.94);
    }
  }

  &.is-danger {
    color: var(--v2-danger);

    .v2vc-ctrl__ic {
      background: var(--v2-danger);
      color: #FFFFFF;
    }

    &:hover .v2vc-ctrl__ic {
      filter: brightness(0.94);
    }
  }
}

.v2vc-ctrl__ic {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: var(--v2-bg-elevated);
  color: var(--v2-ink-1);
  display: grid;
  place-items: center;
  transition: background-color 160ms ease, color 160ms ease, filter 140ms ease;

  svg { width: 20px; height: 20px; }

  .v2vc-ctrl:hover:not(:disabled):not(.is-on):not(.is-danger):not(.is-accept) & {
    background: var(--v2-bg-pill-hover);
  }
}

// 按钮组错峰波浪 + FLIP 横向丝滑展开（挂断平滑右移，其余按键依次自然浮现）
.v2vc-ctrl-pop-enter-active {
  transition:
    opacity 280ms cubic-bezier(0.22, 1, 0.36, 1) var(--ctrl-delay, 0ms),
    transform 380ms cubic-bezier(0.22, 1.12, 0.36, 1) var(--ctrl-delay, 0ms);
}

.v2vc-ctrl-pop-leave-active {
  position: absolute;
  pointer-events: none;
  transition: opacity 180ms ease, transform 240ms cubic-bezier(0.32, 0.72, 0, 1);
}

.v2vc-ctrl-pop-move {
  transition: transform 380ms cubic-bezier(0.22, 1, 0.36, 1);
}

.v2vc-ctrl-pop-enter-from,
.v2vc-ctrl-pop-leave-to {
  opacity: 0;
  transform: translate3d(0, 14px, 0) scale(0.84);
}

// 设置底部抽屉
.v2vc-sheet-mask {
  position: absolute;
  inset: 0;
  z-index: 30;
  background: rgba(20, 18, 15, 0.36);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.v2vc-sheet {
  width: 100%;
  max-height: 82%;
  border-radius: 22px 22px 0 0;
  background: var(--v2-bg-canvas);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.v2vc-sheet__grabber {
  width: 36px;
  height: 4px;
  margin: 10px auto 2px;
  border-radius: 999px;
  background: var(--v2-line-strong);
  flex-shrink: 0;
}

.v2vc-sheet__head {
  height: 44px;
  padding: 0 16px 0 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;

  h3 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--v2-ink-1);
  }
}

.v2vc-sheet__done {
  border: none;
  border-radius: 8px;
  background: transparent;
  padding: 5px 8px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--v2-accent-ink);
  white-space: nowrap;
  cursor: pointer;

  &:hover { background: var(--v2-bg-hover); }
}

.v2vc-sheet__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 16px calc(20px + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.v2vc-sheet__hint {
  font-size: 12px;
  line-height: 1.5;
  color: var(--v2-ink-3);
}

.v2vc-sheet__err {
  font-size: 12px;
  color: var(--v2-danger);
}

.v2vc-sheet-card {
  flex-shrink: 0;
  border-radius: 15px;
  background: var(--v2-bg-surface);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.v2vc-sheet-row {
  position: relative;
  padding: 12px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  & + .v2vc-sheet-row::before {
    content: '';
    position: absolute;
    left: 14px;
    right: 14px;
    top: 0;
    height: 1px;
    background: var(--v2-line);
  }

  &.is-col {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
}

.v2vc-sheet-row__text {
  display: flex;
  flex-direction: column;
  gap: 2px;

  span { font-size: 13.5px; color: var(--v2-ink-1); }
  small { font-size: 11.5px; color: var(--v2-ink-3); }
}

.v2vc-device-select {
  width: 100%;
  --v2-select-height: 36px;
  --v2-select-radius: 9px;
  --v2-select-bg: var(--v2-bg-canvas);
  --v2-select-ink: var(--v2-ink-1);
  --v2-select-border: var(--v2-line);
  --v2-select-border-hover: var(--v2-line-strong);
  --v2-select-icon: var(--v2-ink-3);
  --v2-select-padding-x: 10px;
}

.v2vc-sheet-row__inline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13.5px;
  color: var(--v2-ink-1);

  output { font-size: 12px; color: var(--v2-ink-3); }
}

.v2vc-seg {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 3px;
  padding: 3px;
  border-radius: 10px;
  background: var(--v2-bg-canvas);
}

.v2vc-seg__btn {
  height: 28px;
  padding: 0 6px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--v2-ink-2);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease;

  &.is-active {
    background: var(--v2-bg-surface);
    color: var(--v2-ink-1);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.v2vc-switch {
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

  &:active span { width: 22px; }

  &.is-on {
    background: var(--v2-accent);
    span { transform: translateX(18px); }
    &:active span { transform: translateX(15px); }
  }
}

.v2vc-sheet__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 4px;
}

// 空间路径形变过渡：主舞台 <-> 胶囊真实坐标自然飞入/展开；挂断时沉静收尾
.v2vc-stage-morph-enter-active {
  transition: opacity 240ms ease;

  .v2vc-shell {
    transition: transform 340ms cubic-bezier(0.22, 1.06, 0.36, 1), opacity 240ms ease;
  }
}

.v2vc-stage-morph-leave-active {
  transition: opacity 240ms ease;

  .v2vc-shell {
    transition: transform 280ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms ease;
  }
}

.v2vc-stage-morph-enter-from {
  opacity: 0;

  .v2vc-shell {
    opacity: 0;
    transform: translate3d(0, 16px, 0) scale(0.94);
  }

  &.is-minimizing .v2vc-shell {
    transform: translate3d(var(--v2vc-morph-x, 0px), var(--v2vc-morph-y, -24px), 0) scale(0.56);
  }
}

.v2vc-stage-morph-leave-to {
  opacity: 0;

  .v2vc-shell {
    opacity: 0;
    transform: translate3d(0, 14px, 0) scale(0.95);
  }

  &.is-minimizing .v2vc-shell {
    transform: translate3d(var(--v2vc-morph-x, 0px), var(--v2vc-morph-y, -24px), 0) scale(0.46);
  }
}

.v2vc-shell.is-ending {
  transform: translate3d(0, 10px, 0) scale(0.96);
  opacity: 0.78;
  transition: transform 300ms cubic-bezier(0.32, 0.72, 0, 1) 120ms, opacity 260ms ease 120ms;
}

.v2vc-island-morph-enter-active {
  transition: opacity 220ms ease 50ms, transform 320ms cubic-bezier(0.22, 1.16, 0.36, 1) 40ms;
}

.v2vc-island-morph-leave-active {
  transition: opacity 180ms ease, transform 220ms cubic-bezier(0.32, 0.72, 0, 1);
}

.v2vc-island-morph-enter-from,
.v2vc-island-morph-leave-to {
  opacity: 0;
  transform: scale(0.84);
}

.v2vc-sheet-morph-enter-active,
.v2vc-sheet-morph-leave-active {
  transition: opacity 180ms ease;

  .v2vc-sheet {
    transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }
}

.v2vc-sheet-morph-enter-from,
.v2vc-sheet-morph-leave-to {
  opacity: 0;

  .v2vc-sheet {
    transform: translate3d(0, 36px, 0);
  }
}

.v2vc-toast-morph-enter-active,
.v2vc-toast-morph-leave-active {
  transition: opacity 180ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.v2vc-toast-morph-enter-from,
.v2vc-toast-morph-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}

.tabular { font-variant-numeric: tabular-nums; }

// 移动端：原生全屏通透舞台 + 自由拖拽贴边胶囊
@media (max-width: 768px) {
  .v2vc-backdrop {
    padding: 0;
    background: var(--v2-bg-canvas);
  }

  .v2vc-shell,
  .v2vc-shell.is-active,
  .v2vc-shell.is-screen {
    width: 100%;
    height: 100dvh;
    min-height: 100dvh;
    max-height: 100dvh;
    border-radius: 0;
    border: none;
    box-shadow: none;
  }

  .v2vc-top {
    padding-top: env(safe-area-inset-top, 0px);
    height: calc(54px + env(safe-area-inset-top, 0px));
  }

  .v2vc-body {
    padding: clamp(32px, 8vh, 64px) 20px 16px;
    gap: 22px;
  }

  .v2vc-dock {
    gap: 10px;
    padding: 0;

    &.is-incoming {
      gap: 72px;
    }
  }

  .v2vc-ctrl {
    min-width: 54px;
    padding: 2px 2px;
    font-size: 11px;
  }

  .v2vc-ctrl__ic {
    width: 48px;
    height: 48px;
    border-radius: 50%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .v2vc-radar,
  .v2vc-live-dot,
  .v2vc-wait-dots i {
    animation: none !important;
  }
}
</style>
