// 帧调度：requestAnimationFrame 在页面隐藏/被遮挡/切到后台时完全停摆，
// 而音频与 MediaRecorder 不会停——只靠 rAF 推进的预览/导出进度条会冻结不动，
// 回到前台才跳变。这里让 rAF 与 setTimeout 竞速：前台 rAF 先到（平滑），
// 后台 rAF 不触发时由定时器推进（浏览器会把后台定时器节流到约 1 秒一次，
// 进度仍持续前进、音画不脱节）。先到的一路执行回调，另一路立即取消。

export function createFrameScheduler(env = {}) {
  const raf = env.requestAnimationFrame
    ?? (typeof requestAnimationFrame === "function" ? requestAnimationFrame : null);
  const caf = env.cancelAnimationFrame
    ?? (typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : null);
  const setT = env.setTimeout ?? setTimeout;
  const clearT = env.clearTimeout ?? clearTimeout;
  const fallbackMs = env.fallbackMs ?? 50;

  // schedule(cb) -> cancel()：cb 只执行一次，cancel 后不再执行
  return function schedule(cb) {
    let done = false;
    let rafId = null;
    let timer = null;
    const cleanup = () => {
      if (rafId !== null && caf) caf(rafId);
      if (timer !== null) clearT(timer);
      rafId = timer = null;
    };
    const fire = () => {
      if (done) return;
      done = true;
      cleanup();
      cb();
    };
    if (raf) rafId = raf(fire);
    timer = setT(fire, fallbackMs);
    return () => {
      if (done) return;
      done = true;
      cleanup();
    };
  };
}

export const scheduleFrame = createFrameScheduler();
