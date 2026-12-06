// Pose matching helpers. Pure functions, no React, so they are easy to test and tune.

const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;

// Nose, elbows, wrists, hips. Shoulders are left out because after normalization
// they are always at (-0.5, 0) / (0.5, 0) and would only dilute the score.
export const KEY_POINTS = [0, 13, 14, 15, 16, 23, 24];

/**
 * Makes a pose independent of where you stand and how far you are from the camera:
 * centers it on the middle of the shoulders and scales it so shoulder width = 1.
 * Running it on an already normalized pose returns the same pose, so saved poses
 * in either format can be used.
 */
export function normalizePose(landmarks) {
  if (!landmarks || landmarks.length <= RIGHT_SHOULDER) return null;
  const ls = landmarks[LEFT_SHOULDER];
  const rs = landmarks[RIGHT_SHOULDER];
  const cx = (ls.x + rs.x) / 2;
  const cy = (ls.y + rs.y) / 2;
  const scale = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  if (scale < 1e-4) return null;

  return landmarks.map((p) => {
    const out = { x: (p.x - cx) / scale, y: (p.y - cy) / scale };
    if (p.visibility !== undefined) out.visibility = p.visibility;
    return out;
  });
}

/** RMS distance over the key points. Points the camera can't see are skipped. */
export function poseDistance(live, reference) {
  let sum = 0;
  let count = 0;
  for (const i of KEY_POINTS) {
    const p = live[i];
    const q = reference[i];
    if (!p || !q) continue;
    if (p.visibility !== undefined && p.visibility < 0.3) continue;
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    sum += dx * dx + dy * dy;
    count += 1;
  }
  // Need at least the arms to say anything useful.
  return count >= 4 ? Math.sqrt(sum / count) : Infinity;
}

/** Closest meme under the threshold, or null. strength: 1 = perfect, 0 = at threshold. */
export function findBestMatch(livePose, memes, threshold) {
  if (!livePose) return null;
  let best = null;
  for (const meme of memes) {
    const distance = poseDistance(livePose, meme.pose);
    if (distance < threshold && (!best || distance < best.distance)) {
      best = { id: meme.id, distance };
    }
  }
  if (best) best.strength = 1 - best.distance / threshold;
  return best;
}

/**
 * Debounces frame-by-frame matches so the result doesn't flicker:
 * a new pose must hold for `enterFrames` frames to show up,
 * and the current one stays for `exitFrames` frames after it is lost.
 */
export function createStabilizer({ enterFrames = 4, exitFrames = 10 } = {}) {
  let current = null;
  let candidate = null;
  let candidateFrames = 0;
  let missedFrames = 0;

  return function update(id) {
    if (id === current) {
      candidate = null;
      candidateFrames = 0;
      missedFrames = 0;
      return current;
    }
    if (id === null) {
      candidate = null;
      candidateFrames = 0;
      if (current !== null && ++missedFrames >= exitFrames) {
        current = null;
        missedFrames = 0;
      }
      return current;
    }
    if (id === candidate) {
      if (++candidateFrames >= enterFrames) {
        current = id;
        candidate = null;
        candidateFrames = 0;
        missedFrames = 0;
      }
    } else {
      candidate = id;
      candidateFrames = 1;
    }
    return current;
  };
}
