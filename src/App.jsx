import { useEffect, useRef, useState } from 'react';
import { Holistic, POSE_CONNECTIONS } from '@mediapipe/holistic';
import { Camera } from '@mediapipe/camera_utils';
import { drawConnectors, drawLandmarks } from '@mediapipe/drawing_utils';
import * as POSES from './poses.js';
import { createStabilizer, findBestMatch, normalizePose } from './poseMatching.js';

const BASE = import.meta.env.BASE_URL;
const STORAGE_KEY = 'i-meme.custom-poses';
const COUNTDOWN_SECONDS = 3;

const PRESET_MEMES = [
  { id: 'absolute_cinema', label: 'Absolute Cinema', image: 'absolute_cinema.png', pose: POSES.absolute_cinema },
  { id: 'curry_shooting', label: 'Curry Shooting', image: 'curry_shooting.png', pose: POSES.curry_shooting },
  { id: 'ragebait', label: 'Ragebait', image: 'ragebait.png', pose: POSES.ragebait },
  { id: 'disbelif', label: 'Disbelief', image: 'disbelif.png', pose: POSES.disbelif },
  { id: 'wondering', label: 'Wondering', image: 'wondering.png', pose: POSES.wondering },
  { id: 'rizz', label: 'Rizz', image: 'rizz.png', pose: POSES.rizz },
].map((m) => ({ ...m, image: `${BASE}${m.image}`, pose: normalizePose(m.pose) }));

function loadCustomMemes() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function saveCustomMemes(memes) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memes));
  } catch {
    // Storage can be unavailable (private mode); custom poses just won't persist.
  }
}

// Store x/y only, rounded, so the JSON is short enough to paste into poses.js.
const compactPose = (pose) =>
  pose.map((p) => ({ x: +p.x.toFixed(4), y: +p.y.toFixed(4) }));

export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const [status, setStatus] = useState('loading'); // loading | live | error
  const [customMemes, setCustomMemes] = useState(loadCustomMemes);
  const [match, setMatch] = useState(null); // { id, strength }
  const [threshold, setThreshold] = useState(0.4);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [countdown, setCountdown] = useState(null);
  const [poseName, setPoseName] = useState('');
  const [toast, setToast] = useState(null);

  const memes = [...PRESET_MEMES, ...customMemes];
  const activeMeme = memes.find((m) => m.id === match?.id) ?? null;

  // The MediaPipe callback runs outside React, so it reads the latest values from refs
  // instead of re-creating the model (and the camera) every time state changes.
  const memesRef = useRef(memes);
  const thresholdRef = useRef(threshold);
  const showSkeletonRef = useRef(showSkeleton);
  const livePoseRef = useRef(null);
  memesRef.current = memes;
  thresholdRef.current = threshold;
  showSkeletonRef.current = showSkeleton;

  useEffect(() => saveCustomMemes(customMemes), [customMemes]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(id);
  }, [toast]);

  // Model + camera: created once, torn down on unmount.
  useEffect(() => {
    let cancelled = false;
    let isLive = false;
    let lastPublished = null;
    const stabilize = createStabilizer();

    const publish = (next) => {
      const key = next ? `${next.id}:${Math.round(next.strength * 20)}` : 'none';
      if (key === lastPublished) return;
      lastPublished = key;
      setMatch(next);
    };

    const holistic = new Holistic({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/holistic@0.5.1675471629/${file}`,
    });
    holistic.setOptions({
      modelComplexity: 1,
      smoothLandmarks: true,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });

    holistic.onResults((results) => {
      if (cancelled) return;
      if (!isLive) {
        isLive = true;
        setStatus('live');
      }

      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (!canvas || !video) return;
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const landmarks = results.poseLandmarks;
      if (landmarks && showSkeletonRef.current) {
        drawConnectors(ctx, landmarks, POSE_CONNECTIONS, { color: 'rgba(255,255,255,0.75)', lineWidth: 3 });
        drawLandmarks(ctx, landmarks, { color: '#007AFF', fillColor: '#ffffff', lineWidth: 2, radius: 4 });
      }

      const livePose = normalizePose(landmarks);
      livePoseRef.current = livePose;

      const best = findBestMatch(livePose, memesRef.current, thresholdRef.current);
      const stableId = stabilize(best?.id ?? null);
      if (!stableId) publish(null);
      else if (best?.id === stableId) publish({ id: stableId, strength: best.strength });
      // Otherwise we're inside the hold window: keep showing the previous result.
    });

    const camera = new Camera(videoRef.current, {
      onFrame: async () => {
        if (!cancelled) await holistic.send({ image: videoRef.current });
      },
      width: 1280,
      height: 720,
    });
    camera.start().catch((err) => {
      console.error('Camera failed:', err);
      if (!cancelled) setStatus('error');
    });

    return () => {
      cancelled = true;
      camera.stop();
      holistic.close();
    };
  }, []);

  // Recording countdown.
  useEffect(() => {
    if (countdown === null) return;
    if (countdown > 0) {
      const id = setTimeout(() => setCountdown((c) => c - 1), 1000);
      return () => clearTimeout(id);
    }

    setCountdown(null);
    const pose = livePoseRef.current;
    if (!pose) {
      setToast('No body detected. Step back so your arms are in frame.');
      return;
    }
    const label = poseName.trim() || `My pose ${customMemes.length + 1}`;
    setCustomMemes((prev) => [
      ...prev,
      { id: `custom-${Date.now()}`, label, image: null, pose: compactPose(pose), custom: true },
    ]);
    setPoseName('');
    setToast(`Saved “${label}”. Strike it again to test.`);
  }, [countdown]); // eslint-disable-line react-hooks/exhaustive-deps

  const startRecording = () => {
    if (countdown === null && status === 'live') setCountdown(COUNTDOWN_SECONDS);
  };

  const deleteMeme = (id) => setCustomMemes((prev) => prev.filter((m) => m.id !== id));

  const copyPose = async (meme) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(meme.pose));
      setToast(`Copied “${meme.label}” pose JSON.`);
    } catch {
      setToast('Clipboard is blocked in this browser.');
    }
  };

  const statusLabel = { loading: 'Loading model', live: 'Live', error: 'Camera blocked' }[status];

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <div className="brand-dot" />
          <div>
            <h1 className="brand-title">i-meme</h1>
            <p className="brand-subtitle">Strike a pose. Become the meme.</p>
          </div>
        </div>
        <div className={`status-pill status-${status}`}>
          <span className="status-dot" />
          {statusLabel}
        </div>
      </header>

      <main className="stage">
        <section className="panel camera-panel">
          <video ref={videoRef} className="mirror camera-video" autoPlay muted playsInline />
          <canvas ref={canvasRef} className="mirror camera-canvas" />
          <div className="vignette" />

          {status === 'loading' && <div className="camera-message">Warming up the pose model…</div>}
          {status === 'error' && (
            <div className="camera-message">
              Camera access was blocked.
              <br />
              Allow it in the address bar and reload.
            </div>
          )}

          {countdown !== null && (
            <div className="countdown" key={countdown}>
              <span>{countdown || 'Hold'}</span>
            </div>
          )}

          {activeMeme && (
            <div className="match-chip">
              <span className="match-dot" />
              {activeMeme.label}
              <span className="match-strength">{Math.round(match.strength * 100)}%</span>
            </div>
          )}
        </section>

        <section className="panel result-panel">
          {activeMeme ? (
            <div className="result" key={activeMeme.id}>
              {activeMeme.image ? (
                <img className="result-image" src={activeMeme.image} alt={activeMeme.label} />
              ) : (
                <div className="result-placeholder">{activeMeme.label}</div>
              )}
              <div className="result-meta">
                <h2 className="result-title">{activeMeme.label}</h2>
                <div className="strength-bar">
                  <div className="strength-fill" style={{ width: `${Math.round(match.strength * 100)}%` }} />
                </div>
              </div>
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon" />
              <p className="empty-title">No meme yet</p>
              <p className="empty-subtitle">Copy a pose from the library below and hold it for a moment.</p>
            </div>
          )}
        </section>
      </main>

      <section className="toolbar">
        <form
          className="record-group"
          onSubmit={(e) => {
            e.preventDefault();
            startRecording();
          }}
        >
          <input
            className="text-input"
            value={poseName}
            onChange={(e) => setPoseName(e.target.value)}
            placeholder="Name your pose"
            maxLength={32}
          />
          <button className="btn-primary" type="submit" disabled={status !== 'live' || countdown !== null}>
            {countdown !== null ? `Recording in ${countdown}…` : `Record pose (${COUNTDOWN_SECONDS}s)`}
          </button>
        </form>

        <label className="control">
          <span className="control-label">Sensitivity</span>
          <input
            type="range"
            min="0.15"
            max="0.8"
            step="0.05"
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
          />
          <span className="control-value">{threshold < 0.3 ? 'Strict' : threshold > 0.55 ? 'Loose' : 'Normal'}</span>
        </label>

        <label className="control">
          <input type="checkbox" checked={showSkeleton} onChange={(e) => setShowSkeleton(e.target.checked)} />
          <span className="control-label">Skeleton</span>
        </label>
      </section>

      <section className="library">
        {memes.map((meme) => (
          <div key={meme.id} className={`library-card ${meme.id === activeMeme?.id ? 'is-active' : ''}`}>
            {meme.image ? (
              <img className="library-thumb" src={meme.image} alt="" loading="lazy" />
            ) : (
              <div className="library-thumb library-thumb-text">{meme.label.slice(0, 2)}</div>
            )}
            <span className="library-label">{meme.label}</span>
            {meme.custom && (
              <div className="library-actions">
                <button type="button" onClick={() => copyPose(meme)}>Copy JSON</button>
                <button type="button" onClick={() => deleteMeme(meme.id)}>Delete</button>
              </div>
            )}
          </div>
        ))}
      </section>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
