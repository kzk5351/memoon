'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import { callGemini, callGeminiJSON } from '../lib/api';

const KEY = 'kazu-memo-v2';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const sv = (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} };

const NOTEBOOKS = [
  { id: 'kizuki', name: '気づき', emoji: '💡', color: '#FF9500', desc: '日々の気づき・学び・感じたこと' },
  { id: 'gyomu', name: '業務', emoji: '💼', color: '#007AFF', desc: '仕事のメモ・会議・タスク' },
  { id: 'info', name: '必要情報', emoji: '📋', color: '#5856D6', desc: '保存しておきたい情報・リファレンス' },
];

const defaults = () => ({
  notebooks: { kizuki: { entries: [] }, gyomu: { entries: [] }, info: { entries: [] } },
  tasks: [],
  apiKey: '',
});

const SYS = `ユーザーのメモを分析せよ。メモの内容を意味のまとまりごとにsegmentsに分解し、各segmentにcategoryとnoteを付けろ。
tasksはメモから抽出した実行可能なアクションのみ。明示的タスクだけでなく、文脈から暗示されるタスクも抽出せよ。
urgencyは高=今日〜明日、中=今週中、低=来週以降。importanceは高=やらないと損失、中=やった方が良い、低=ベター。
感想や記述はtaskにしない。タスクがなければ空配列。`;

const segColors = {
  '事実': '#8E8E93', '気づき': '#FF9500', '課題': '#FF3B30', 'アイデア': '#5856D6',
  '感情': '#FF2D55', '情報': '#007AFF', 'タスク': '#34C759',
};

export default function App() {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('home');
  const [activeNB, setActiveNB] = useState(null);
  const [input, setInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [toast, setToast] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const inputRef = useRef(null);

  useEffect(() => { const d = load() || defaults(); setData(d); setKeyInput(d.apiKey || ''); }, []);
  useEffect(() => { if (data) sv(data); }, [data]);

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), m.includes('❌') ? 5000 : 2000); };
  const upd = (fn) => setData(prev => fn(prev));
  if (!data) return <div style={S.center}><span style={{ color: '#AEAEB2' }}>読み込み中</span></div>;

  const hasKey = !!data.apiKey;
  const pendingTasks = data.tasks.filter(t => t.status === 'pending');
  const acceptedTasks = data.tasks.filter(t => t.status === 'accepted');

  function addEntry() {
    if (!input.trim() || !activeNB) return;
    upd(p => ({
      ...p,
      notebooks: { ...p.notebooks, [activeNB]: { entries: [...p.notebooks[activeNB].entries, { id: Date.now().toString(), text: input.trim(), ts: Date.now(), segments: null }] } },
    }));
    setInput('');
    flash('追加しました');
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  async function analyzeEntry(nbId, entryId) {
    const entry = data.notebooks[nbId]?.entries.find(e => e.id === entryId);
    if (!entry?.text) return;
    if (!hasKey) { flash('⚙️設定からAPIキーを入力してください'); return; }
    setAnalyzing(true);
    const res = await callGeminiJSON(data.apiKey, SYS, [{ role: 'user', content: entry.text }], 2500);
    if (res?.json) {
      const json = res.json;
      upd(p => {
        const nb = { ...p.notebooks[nbId] };
        nb.entries = nb.entries.map(e => e.id === entryId ? { ...e, segments: json.segments || [] } : e);
        const nbName = NOTEBOOKS.find(n => n.id === nbId)?.name || '';
        const newTasks = (json.tasks || []).map(t => ({
          id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
          text: t.text, urgency: t.urgency || '中', importance: t.importance || '中',
          day: t.day || '未定', minutes: t.minutes || 30, reason: t.reason || '',
          from: nbName, status: 'pending', createdAt: Date.now(),
        }));
        return { ...p, notebooks: { ...p.notebooks, [nbId]: nb }, tasks: [...p.tasks, ...newTasks] };
      });
      flash(`✅ 分析完了${(json.tasks?.length || 0) > 0 ? ` · ${json.tasks.length}タスク提案` : ''}`);
    } else {
      flash(`❌ ${res?.error || 'エラー'}${res?.raw ? '\n' + res.raw.slice(0, 80) : ''}`);
    }
    setAnalyzing(false);
  }

  function acceptTask(id) { upd(p => ({ ...p, tasks: p.tasks.map(t => t.id === id ? { ...t, status: 'accepted' } : t) })); }
  function rejectTask(id) { upd(p => ({ ...p, tasks: p.tasks.map(t => t.id === id ? { ...t, status: 'rejected' } : t) })); }
  function deleteTask(id) { upd(p => ({ ...p, tasks: p.tasks.filter(t => t.id !== id) })); }
  function deleteEntry(nbId, entryId) { upd(p => ({ ...p, notebooks: { ...p.notebooks, [nbId]: { entries: p.notebooks[nbId].entries.filter(e => e.id !== entryId) } } })); }

  function copyForSecretary() {
    const txt = acceptedTasks.map(t => `${t.text}\t${t.importance}\t${t.day === '未定' ? '未指定' : t.day + '曜'}\t${t.minutes || 30}`).join('\n');
    navigator.clipboard?.writeText(txt).then(() => flash('AI秘書用にコピー済')).catch(() => flash('コピー失敗'));
  }

  const toastEl = toast ? <div style={S.toast}>{toast}</div> : null;

  const tabBar = (
    <div style={S.tabBar}>
      {[
        { id: 'home', icon: '📝', label: 'メモ' },
        { id: 'tasks', icon: '☑️', label: `タスク${pendingTasks.length ? ` (${pendingTasks.length})` : ''}` },
        { id: 'settings', icon: '⚙️', label: '設定' },
      ].map(t => (
        <button key={t.id} onClick={() => { setTab(t.id); setActiveNB(null); }} style={{ ...S.tabBtn, color: tab === t.id || (tab === 'notebook' && t.id === 'home') ? '#007AFF' : '#8E8E93' }}>
          <span style={{ fontSize: 22 }}>{t.icon}</span>
          <span style={{ fontSize: 10, fontWeight: 600 }}>{t.label}</span>
        </button>
      ))}
    </div>
  );

  // ═══ HOME ═══
  if (tab === 'home') return (
    <div style={S.page}>
      <div style={S.scroll}>
        <div style={{ padding: '56px 20px 0' }}>
          <div style={{ font: '700 34px/1 var(--f)' }}>メモ</div>
          <div style={{ font: '400 14px/1 var(--f)', color: 'var(--t3)', marginTop: 8 }}>3つのノートに書き溜める</div>
        </div>
        <div style={{ padding: '20px 20px 120px' }}>
          {NOTEBOOKS.map((nb, i) => {
            const entries = data.notebooks[nb.id]?.entries || [];
            const last = entries[entries.length - 1];
            return (
              <div key={nb.id} className="fi" onClick={() => { setActiveNB(nb.id); setTab('notebook'); }} style={{
                ...S.card, cursor: 'pointer', marginBottom: 12, animationDelay: `${i * .05}s`,
                borderLeft: `4px solid ${nb.color}`, borderRadius: '4px 14px 14px 4px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 28 }}>{nb.emoji}</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ font: '700 17px/1 var(--f)' }}>{nb.name}</div>
                    <div style={{ font: '400 12px/1 var(--f)', color: 'var(--t3)', marginTop: 4 }}>{nb.desc}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ font: '700 20px/1 var(--f)', color: nb.color }}>{entries.length}</div>
                    <div style={{ font: '400 10px/1 var(--f)', color: 'var(--t4)', marginTop: 2 }}>件</div>
                  </div>
                </div>
                {last && <div style={{ font: '400 13px/1.3 var(--f)', color: 'var(--t3)', marginTop: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', paddingLeft: 38 }}>{last.text.slice(0, 60)}</div>}
              </div>
            );
          })}
          {pendingTasks.length > 0 && (
            <div onClick={() => setTab('tasks')} style={{ ...S.card, cursor: 'pointer', borderLeft: '4px solid #34C759', borderRadius: '4px 14px 14px 4px', background: '#34C75908' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 24 }}>☑️</span>
                <div style={{ flex: 1, font: '600 15px/1 var(--f)' }}>{pendingTasks.length}件のタスク提案</div>
                <span style={{ font: '500 13px/1 var(--f)', color: '#34C759' }}>確認 →</span>
              </div>
            </div>
          )}
        </div>
      </div>
      {tabBar}{toastEl}
    </div>
  );

  // ═══ NOTEBOOK ═══
  if (tab === 'notebook' && activeNB) {
    const nb = NOTEBOOKS.find(n => n.id === activeNB);
    const entries = [...(data.notebooks[activeNB]?.entries || [])].reverse();
    return (
      <div style={S.page}>
        <div style={{ padding: '52px 16px 10px', borderBottom: '1px solid var(--brd)', background: '#fff' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <button onClick={() => setTab('home')} style={S.backBtn}>‹ メモ</button>
            <div style={{ flex: 1, textAlign: 'center', font: '600 15px/1 var(--f)', color: nb.color }}>{nb.emoji} {nb.name}</div>
            <div style={{ width: 60 }} />
          </div>
        </div>
        <div style={S.scroll}>
          <div style={{ padding: '16px 20px', background: '#fff', borderBottom: '1px solid var(--brd)' }}>
            <textarea ref={inputRef} value={input} onChange={e => setInput(e.target.value)} placeholder={`${nb.name}を書く…`} style={S.textarea} />
            <button onClick={addEntry} disabled={!input.trim()} style={{ ...S.btnP, marginTop: 10, background: nb.color, opacity: input.trim() ? 1 : .35 }}>追加</button>
          </div>
          <div style={{ padding: '12px 20px 140px' }}>
            {entries.length === 0 && <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--t3)' }}>まだ書き込みがありません</div>}
            {entries.map((e, i) => (
              <div key={e.id} className="fi" style={{ ...S.card, marginBottom: 10, animationDelay: `${Math.min(i, 8) * .03}s` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ font: '500 11px/1 var(--f)', color: 'var(--t4)' }}>
                    {new Date(e.ts).toLocaleDateString('ja-JP', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {hasKey && !e.segments && (
                      <button onClick={() => analyzeEntry(activeNB, e.id)} disabled={analyzing} style={{
                        padding: '5px 12px', borderRadius: 14, border: `1px solid ${nb.color}30`,
                        background: nb.color + '0A', color: nb.color, font: '600 11px/1 var(--f)', cursor: 'pointer',
                      }}>{analyzing ? '…' : '✨ 分析'}</button>
                    )}
                    <button onClick={() => deleteEntry(activeNB, e.id)} style={{ background: 'none', border: 'none', color: 'var(--t4)', fontSize: 14, cursor: 'pointer' }}>✕</button>
                  </div>
                </div>
                <div style={{ font: '400 15px/1.7 var(--f)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{e.text}</div>
                {e.segments && e.segments.length > 0 && (
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--brd)' }}>
                    <div style={{ font: '700 11px/1 var(--f)', color: 'var(--t3)', marginBottom: 8 }}>分析結果</div>
                    {e.segments.map((seg, j) => (
                      <div key={j} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 6 }}>
                        <span style={{
                          padding: '3px 8px', borderRadius: 8, flexShrink: 0,
                          font: '600 10px/1 var(--f)', color: segColors[seg.category] || '#8E8E93',
                          background: (segColors[seg.category] || '#8E8E93') + '12',
                          border: `1px solid ${(segColors[seg.category] || '#8E8E93')}25`,
                        }}>{seg.category}</span>
                        <div>
                          <div style={{ font: '500 13px/1.3 var(--f)' }}>{seg.text}</div>
                          <div style={{ font: '400 11px/1.3 var(--f)', color: 'var(--t3)', marginTop: 2 }}>{seg.note}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        {tabBar}{toastEl}
      </div>
    );
  }

  // ═══ TASKS ═══
  if (tab === 'tasks') {
    const urgOrd = { '高': 0, '中': 1, '低': 2 };
    const sorted = [...pendingTasks].sort((a, b) => (urgOrd[a.urgency] || 1) - (urgOrd[b.urgency] || 1));
    const TaskCard = ({ t, actions }) => {
      const uc = t.urgency === '高' ? '#FF3B30' : t.urgency === '中' ? '#FF9500' : '#8E8E93';
      const ic = t.importance === '高' ? '#FF3B30' : t.importance === '中' ? '#FF9500' : '#8E8E93';
      return (
        <div className="fi" style={{ ...S.card, marginBottom: 8, padding: '14px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ font: '600 14px/1.5 var(--f)' }}>{t.text}</div>
              {t.reason && <div style={{ font: '400 12px/1.4 var(--f)', color: 'var(--t3)', marginTop: 4 }}>💬 {t.reason}</div>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                <span style={{ ...S.badge, color: uc, background: uc + '10', borderColor: uc + '25' }}>🚨 {t.urgency}</span>
                <span style={{ ...S.badge, color: ic, background: ic + '10', borderColor: ic + '25' }}>⭐ {t.importance}</span>
                {t.day && t.day !== '未定' && <span style={{ ...S.badge, color: '#007AFF', background: '#007AFF10', borderColor: '#007AFF25' }}>📅 {t.day}</span>}
                <span style={{ ...S.badge, color: '#5856D6', background: '#5856D610', borderColor: '#5856D625' }}>⏱ {t.minutes}分</span>
                <span style={{ ...S.badge, color: 'var(--t4)', background: 'var(--bg)', borderColor: 'var(--brd)' }}>{t.from}</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0, paddingTop: 2 }}>{actions}</div>
          </div>
        </div>
      );
    };
    return (
      <div style={S.page}>
        <div style={S.scroll}>
          <div style={{ padding: '56px 20px 0' }}>
            <div style={{ font: '700 34px/1 var(--f)' }}>タスク</div>
          </div>
          <div style={{ padding: '16px 20px 140px' }}>
            {sorted.length > 0 && <div style={{ marginBottom: 24 }}>
              <div style={{ font: '700 13px/1 var(--f)', color: '#FF9500', marginBottom: 12 }}>提案中</div>
              {sorted.map(t => <TaskCard key={t.id} t={t} actions={<>
                <button onClick={() => acceptTask(t.id)} style={{ ...S.smallBtn, color: '#34C759', borderColor: '#34C75930', background: '#34C75908' }}>✓</button>
                <button onClick={() => rejectTask(t.id)} style={{ ...S.smallBtn, color: '#FF3B30', borderColor: '#FF3B3030', background: '#FF3B3008' }}>✕</button>
              </>} />)}
            </div>}
            {acceptedTasks.length > 0 && <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <span style={{ font: '700 13px/1 var(--f)', color: '#34C759' }}>承認済 ({acceptedTasks.length})</span>
                <button onClick={copyForSecretary} style={{ padding: '8px 16px', borderRadius: 18, background: '#007AFF0F', border: '1px solid #007AFF25', color: '#007AFF', font: '600 12px/1 var(--f)', cursor: 'pointer' }}>📋 AI秘書用コピー</button>
              </div>
              {acceptedTasks.map(t => <TaskCard key={t.id} t={t} actions={<button onClick={() => deleteTask(t.id)} style={{ ...S.smallBtn, color: 'var(--t4)', borderColor: 'var(--brd)' }}>✕</button>} />)}
            </div>}
            {sorted.length === 0 && acceptedTasks.length === 0 && (
              <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--t3)' }}>
                <div style={{ fontSize: 40, marginBottom: 12, opacity: .4 }}>☑️</div>
                <div style={{ font: '500 14px/1.4 var(--f)' }}>タスクなし</div>
                <div style={{ font: '400 12px/1.4 var(--f)', marginTop: 4 }}>メモを分析するとタスクが提案されます</div>
              </div>
            )}
          </div>
        </div>
        {tabBar}{toastEl}
      </div>
    );
  }

  // ═══ SETTINGS ═══
  return (
    <div style={S.page}>
      <div style={S.scroll}>
        <div style={{ padding: '56px 20px 0' }}><div style={{ font: '700 34px/1 var(--f)' }}>設定</div></div>
        <div style={{ padding: '20px 20px 140px' }}>
          <div style={S.card}>
            <div style={{ font: '600 15px/1 var(--f)', marginBottom: 12 }}>Gemini APIキー</div>
            {data.apiKey && <div style={{ font: '400 12px/1 var(--f)', color: '#34C759', marginBottom: 10, padding: '8px 12px', background: '#34C75908', borderRadius: 8, border: '1px solid #34C75920' }}>✅ 保存済: {data.apiKey.slice(0, 8)}...{data.apiKey.slice(-4)}</div>}
            <div style={{ font: '400 13px/1.5 var(--f)', color: 'var(--t2)', marginBottom: 14 }}>
              設定するとメモの自動分析が使えます。<br />
              <a href="https://aistudio.google.com/apikey" target="_blank" style={{ color: '#007AFF' }}>無料でAPIキーを取得 →</a>
            </div>
            <input value={keyInput} onChange={e => setKeyInput(e.target.value)} placeholder="AIza..." style={S.input} />
            <button onClick={() => { upd(p => ({ ...p, apiKey: keyInput.trim() })); flash('保存しました'); }} style={{ ...S.btnP, marginTop: 10 }}>保存</button>
            {data.apiKey && <button onClick={async () => {
              flash('テスト中…');
              try {
                const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent', {
                  method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': data.apiKey },
                  body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Say OK' }] }], generationConfig: { maxOutputTokens: 256 } }),
                });
                if (r.ok) { const d = await r.json(); flash(d.candidates?.[0] ? '✅ API接続OK' : '❌ 応答なし'); }
                else flash(`❌ HTTP ${r.status}`);
              } catch (e) { flash('❌ ' + e.message); }
            }} style={{ ...S.btnP, marginTop: 8, background: '#34C759' }}>🔍 API接続テスト</button>}
          </div>
          <div style={{ ...S.card, marginTop: 12 }}>
            <div style={{ font: '600 15px/1 var(--f)', marginBottom: 8 }}>AI秘書連携</div>
            <div style={{ font: '400 13px/1.6 var(--f)', color: 'var(--t2)' }}>
              タスクタブで承認→「AI秘書用コピー」でGASスプレッドシートにそのまま貼り付け可能。
            </div>
          </div>
        </div>
      </div>
      {tabBar}{toastEl}
    </div>
  );
}

const S = {
  page: { height: '100vh', display: 'flex', flexDirection: 'column', background: '#F2F2F7', maxWidth: 430, margin: '0 auto' },
  scroll: { flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch' },
  center: { height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  card: { background: '#fff', borderRadius: 14, padding: '16px 18px', boxShadow: '0 1px 2px rgba(0,0,0,.03)' },
  tabBar: { position: 'fixed', bottom: 0, left: '50%', transform: 'translateX(-50%)', width: '100%', maxWidth: 430, background: 'rgba(255,255,255,.95)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)', borderTop: '1px solid #E5E5EA', display: 'flex', padding: '6px 0 calc(6px + env(safe-area-inset-bottom, 0px))', zIndex: 50 },
  tabBtn: { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, background: 'none', border: 'none', cursor: 'pointer', padding: '6px 0', fontFamily: 'var(--f)' },
  backBtn: { background: 'none', border: 'none', color: '#007AFF', font: '500 17px/1 var(--f)', cursor: 'pointer', padding: '4px 8px' },
  textarea: { width: '100%', minHeight: 80, padding: 14, borderRadius: 12, background: '#F2F2F7', border: '1px solid #E5E5EA', resize: 'vertical', color: '#1C1C1E', font: '400 15px/1.7 var(--f)', outline: 'none' },
  btnP: { width: '100%', padding: 14, borderRadius: 12, border: 'none', color: '#fff', font: '600 15px/1 var(--f)', cursor: 'pointer' },
  smallBtn: { padding: '6px 10px', borderRadius: 10, border: '1px solid', background: '#fff', font: '600 14px/1 var(--f)', cursor: 'pointer', flexShrink: 0 },
  input: { width: '100%', padding: '12px 14px', borderRadius: 10, background: '#F2F2F7', border: '1px solid #E5E5EA', color: '#1C1C1E', font: '400 14px/1 var(--f)', outline: 'none' },
  toast: { position: 'fixed', top: 56, left: '50%', transform: 'translateX(-50%)', padding: '12px 22px', borderRadius: 16, background: 'rgba(0,0,0,.8)', color: '#fff', font: '500 13px/1.4 var(--f)', zIndex: 200, maxWidth: '90%', textAlign: 'center', whiteSpace: 'pre-wrap', wordBreak: 'break-all' },
  badge: { display: 'inline-block', padding: '4px 10px', borderRadius: 10, font: '600 10px/1 var(--f)', border: '1px solid', whiteSpace: 'nowrap' },
};
