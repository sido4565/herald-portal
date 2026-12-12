import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Chat, ControlBar, LiveKitRoom, ParticipantTile, RoomAudioRenderer, TrackLoop, TrackRefContext, useLocalParticipant, useRoomContext, useTracks, VideoTrack } from '@livekit/components-react';
import { RoomEvent, Track } from 'livekit-client';
import '@livekit/components-styles';

const classId = new URLSearchParams(location.search).get('classId');
const api = async (url, options = {}) => {
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
};
const dateLabel = value => value ? new Date(value).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const timeLeft = seconds => `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

function ClassReactions({ hands, setHands, floats, addFloat }) {
  const room = useRoomContext();
  const handRaised = Boolean(hands[room.localParticipant.identity]);

  const send = message => room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(message)), { reliable: true });
  const toggleHand = async () => {
    const raised = !handRaised;
    setHands(current => ({ ...current, [room.localParticipant.identity]: raised }));
    try { await send({ type: 'hand', raised }); } catch { /* Connection status is shown by LiveKit. */ }
  };
  return <>
    <div className="classroom-reaction-bar" aria-label="Class reactions">
      <button type="button" className={handRaised ? 'raised' : ''} onClick={toggleHand} aria-pressed={handRaised}>{handRaised ? '✋ Hand raised' : '✋ Raise hand'}</button>
      {['👏', '👍', '❤️', '❓'].map(emoji => <button type="button" key={emoji} onClick={() => { addFloat(emoji, room.localParticipant.identity); send({ type: 'reaction', emoji }).catch(() => {}); }} aria-label={`React ${emoji}`}>{emoji}</button>)}
      {Object.values(hands).filter(Boolean).length > 0 && <span className="classroom-raised-count">✋ {Object.values(hands).filter(Boolean).length}</span>}
    </div>
    {floats.map(item => <div key={item.id} className="classroom-reaction-float" style={{ left: `${item.left}%` }} aria-hidden="true">{item.emoji}</div>)}
  </>;
}

function ScreenShareControl() {
  const { localParticipant, isScreenShareEnabled } = useLocalParticipant();
  const [error, setError] = useState('');
  const supported = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const toggleScreenShare = async () => {
    setError('');
    try {
      await localParticipant.setScreenShareEnabled(!isScreenShareEnabled);
    } catch (e) {
      if (e?.name === 'AbortError') return;
      if (e?.name === 'NotAllowedError') {
        setError('Screen capture was denied or is blocked by this browser. Allow screen capture if prompted, then try again.');
        return;
      }
      if (e?.name === 'InvalidStateError') {
        setError('Tap Share screen again while the classroom is open in the foreground.');
        return;
      }
      setError('Screen sharing could not start. Check browser permissions and try again.');
    }
  };
  return <>
    <button type="button" className="lk-button" onClick={toggleScreenShare} disabled={!supported} aria-pressed={isScreenShareEnabled} title={supported ? 'Share your screen' : 'Screen sharing is not supported by this browser'}>
      {isScreenShareEnabled ? 'Stop sharing' : 'Share screen'}
    </button>
    {!supported && <span className="classroom-screen-share-hint" role="status">This browser does not support screen sharing in the classroom. Updating may not enable it on a phone. Join from a computer to share your screen.</span>}
    {error && <span className="classroom-screen-share-hint" role="status">{error}</span>}
  </>;
}

function ClassroomConference({ hands }) {
  const [chatOpen, setChatOpen] = useState(false);
  const screenShares = useTracks([Track.Source.ScreenShare], { onlySubscribed: true });
  const cameras = useTracks([Track.Source.Camera], { onlySubscribed: true });
  const hasScreenShare = screenShares.length > 0;
  return <div className={`classroom-conference ${hasScreenShare ? 'has-screen-share' : ''}`}>
    {hasScreenShare && <section className="classroom-share-stage" aria-label="Participant screen share">
      <VideoTrack trackRef={screenShares[0]} autoPlay muted playsInline />
    </section>}
    <section className="classroom-camera-stage" aria-label="Class participants">
      <div className="classroom-participant-grid"><TrackLoop tracks={cameras}><TrackRefContext.Consumer>{trackRef => trackRef && <div className="classroom-participant-wrap"><ParticipantTile trackRef={trackRef} />{hands[trackRef.participant.identity] && <span className="classroom-hand-badge" aria-label="Hand raised">✋</span>}</div>}</TrackRefContext.Consumer></TrackLoop></div>
    </section>
    <div className="classroom-control-row">
      <ControlBar controls={{ microphone: true, camera: true, screenShare: false, chat: false, leave: true }} />
      <ScreenShareControl />
      <button type="button" className="classroom-chat-toggle" onClick={() => setChatOpen(open => !open)} aria-expanded={chatOpen}>{chatOpen ? 'Close chat' : 'Chat'}</button>
    </div>
    {chatOpen && <div className="classroom-chat-panel"><Chat /></div>}
  </div>;
}

function ClassroomLiveRoom() {
  const room = useRoomContext();
  const [hands, setHands] = useState({});
  const [floats, setFloats] = useState([]);
  const addFloat = useCallback((emoji, identity) => {
    const id = `${Date.now()}-${Math.random()}`;
    setFloats(current => [...current, { id, emoji, identity, left: 12 + Math.random() * 76 }]);
    setTimeout(() => setFloats(current => current.filter(item => item.id !== id)), 2400);
  }, []);
  useEffect(() => {
    const onData = (payload, participant) => {
      try {
        const message = JSON.parse(new TextDecoder().decode(payload));
        if (message.type === 'hand' && participant) setHands(current => ({ ...current, [participant.identity]: message.raised }));
        else if (message.type === 'reaction' && participant && ['👏', '👍', '❤️', '❓'].includes(message.emoji)) addFloat(message.emoji, participant.identity);
      } catch { /* Ignore unrelated room data. */ }
    };
    room.on(RoomEvent.DataReceived, onData);
    return () => room.off(RoomEvent.DataReceived, onData);
  }, [room, addFloat]);
  return <>
    <RoomAudioRenderer />
    <ClassroomConference hands={hands} />
    <ClassReactions hands={hands} setHands={setHands} floats={floats} addFloat={addFloat} />
  </>;
}

function Classroom() {
  const [status, setStatus] = useState(null);
  const [timeOffset, setTimeOffset] = useState(0);
  const [tokenInfo, setTokenInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [connectionMessage, setConnectionMessage] = useState('Connecting to Herald classroom…');
  const [classEnded, setClassEnded] = useState(false);

  const loadStatus = useCallback(async () => {
    const data = await api(`/api/live-classes/${encodeURIComponent(classId)}/status`);
    setStatus(data);
    setTimeOffset(Date.parse(data.server_time) - Date.now());
    return data;
  }, []);

  useEffect(() => {
    if (!classId) { setError('The classroom link is missing its class ID.'); return; }
    let alive = true;
    loadStatus().catch(e => alive && setError(e.message));
    const timer = setInterval(() => loadStatus().catch(() => {}), 5000);
    return () => { alive = false; clearInterval(timer); };
  }, [classId, loadStatus]);

  useEffect(() => {
    if (!status?.ends_at) return;
    const update = () => {
      const end = Date.parse(status.ends_at);
      const seconds = Math.max(0, Math.ceil((end - (Date.now() + timeOffset)) / 1000));
      setRemaining(seconds);
      if (seconds === 0 && status.status !== 'COMPLETED') setClassEnded(true);
    };
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [status, timeOffset]);

  const join = async () => {
    setBusy(true); setError('');
    try {
      const info = await api(`/api/live-classes/${encodeURIComponent(classId)}/token`, { method: 'POST', body: '{}' });
      setTokenInfo(info);
      setTimeOffset(Date.parse(info.server_time) - Date.now());
      setStatus(prev => ({ ...prev, ...info.class }));
      setClassEnded(false);
      setConnectionMessage('Joining the classroom…');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const start = async () => {
    setBusy(true); setError('');
    try { await api(`/api/${status?.is_admin ? 'admin' : 'lecturer'}/live-classes/${encodeURIComponent(classId)}/start`, { method: 'POST', body: '{}' }); await loadStatus(); await join(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const end = async () => {
    if (!confirm('End this class for everyone now?')) return;
    setBusy(true); setError('');
    try {
      await api(`/api/${status?.is_admin ? 'admin' : 'lecturer'}/live-classes/${encodeURIComponent(classId)}/end`, { method: 'POST', body: '{}' });
      setTokenInfo(null); setConnected(false); setClassEnded(true); await loadStatus();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const lowTime = remaining <= 300;
  const isLecturer = Boolean(status?.is_lecturer);
  const canManageClass = isLecturer || Boolean(status?.is_admin);
  const ended = classEnded || status?.status === 'COMPLETED' || status?.status === 'ENDING';
  const inFiveMinutes = remaining > 0 && remaining <= 300;
  const displayTitle = status?.title || 'Live classroom';

  const leaveMessage = useCallback(() => {
    setConnected(false);
    setTokenInfo(null);
    if (Date.now() + timeOffset >= Date.parse(status?.ends_at || 0)) setClassEnded(true);
    else setConnectionMessage('You left the classroom. Rejoin while the class is live.');
  }, [status, timeOffset]);

  return <main className="classroom-shell">
    <header className="classroom-header">
      <a href="dashboard.html" className="classroom-brand">Herald <span>Live Classroom</span></a>
      <div className="classroom-header-actions"><button type="button" onClick={() => history.back()} className="classroom-back">Back to portal</button></div>
    </header>
    <section className="classroom-main">
      <div className="classroom-title-row">
        <div><p className="classroom-eyebrow">{status?.course_title || 'Herald Trainer and Consultant'}</p><h1>{displayTitle}</h1><p className="classroom-lecturer">Lecturer: {status?.lecturer_name || '—'}</p></div>
        <div className={`classroom-countdown ${lowTime ? 'low-time' : ''}`} aria-live="polite"><span>TIME REMAINING</span><strong>{timeLeft(remaining)}</strong><small>{lowTime && !ended ? 'Class ends soon' : ended ? 'Scheduled class ended' : 'Synchronized to Herald server'}</small></div>
      </div>
      <div className="classroom-meta"><span>Starts {dateLabel(status?.scheduled_at)}</span><span>Ends {dateLabel(status?.ends_at)}</span><span>{status?.active_students ?? 0} student{status?.active_students === 1 ? '' : 's'} connected</span></div>
      {error && <div className="classroom-alert" role="alert">{error}</div>}
      {ended ? <div className="classroom-state"><div className="classroom-state-icon">✓</div><h2>This scheduled class has ended</h2><p>Herald saved the attendance for this class. You can close this page or return to your dashboard.</p><a className="classroom-primary" href={isLecturer ? 'lecturer-dashboard.html' : 'dashboard.html'}>Return to dashboard</a></div>
        : tokenInfo ? <div className="classroom-video">
          <div className="classroom-status"><span className={connected ? 'connection-dot connected' : 'connection-dot'}></span>{connected ? 'Connected to live class' : connectionMessage}</div>
          <LiveKitRoom token={tokenInfo.token} serverUrl={tokenInfo.url} connect={true} audio={true} video={true}
            onConnected={() => { setConnected(true); setConnectionMessage('Connected to live class'); }}
            onDisconnected={leaveMessage} onError={e => setError(e.message || 'Could not connect to the classroom.')}>
            <ClassroomLiveRoom />
          </LiveKitRoom>
          {canManageClass && <button className="classroom-end" onClick={end} disabled={busy}>End class for everyone</button>}
        </div>
        : <div className="classroom-state">
          <div className="classroom-state-icon">{status?.status === 'LIVE' ? '▶' : '◷'}</div>
          <h2>{status?.status === 'LIVE' ? 'Your classroom is ready' : status?.status === 'COMPLETED' ? 'This class has ended' : 'Waiting for the lecturer to start'}</h2>
          <p>{status?.status === 'LIVE' ? 'Join from inside Herald. Allow microphone and camera access when your browser asks.' : status?.status === 'COMPLETED' ? 'Attendance is saved for this class.' : 'The join button becomes available after the scheduled start and when the lecturer opens the room.'}</p>
          {status?.status === 'LIVE' && <button className="classroom-primary" onClick={join} disabled={busy}>{busy ? 'Joining…' : 'Join classroom'}</button>}
          {canManageClass && status?.status === 'SCHEDULED' && <button className="classroom-primary" onClick={start} disabled={busy}>{busy ? 'Starting…' : 'Start classroom'}</button>}
          {canManageClass && status?.status === 'LIVE' && <button className="classroom-primary" onClick={join} disabled={busy}>{busy ? 'Joining…' : 'Join classroom'}</button>}
        </div>}
      <p className="classroom-help">If your camera or microphone is unavailable, check the site permissions in your browser and rejoin.</p>
    </section>
  </main>;
}

createRoot(document.getElementById('classroom-root')).render(<Classroom />);
