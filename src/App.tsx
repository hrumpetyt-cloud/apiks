import { apiFetch } from './firebase/api';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Briefcase,
  CheckCircle2,
  Code2,
  Cpu,
  Edit3,
  Gauge,
  Globe,
  Image as ImageIcon,
  Layers,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Pin,
  Plus,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Target,
  Trash2,
  UserCircle2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { CoreNetworkHub } from './components/CoreNetworkHub';
import { ParticleBackground } from './components/ParticleBackground';
import { ApiksBrandLogo, ProviderLogo } from './components/ProviderLogo';
import { ResponseTabs, type ResponseTabId } from './components/ResponseTabs';
import {
  AgentInspectorModal,
  CouncilTheaterView,
  ProjectsView,
  StatisticsView,
  ToolsView,
} from './components/Views';
import {
  CORE_ROLES,
  DEFAULT_LANGUAGES,
  DEFAULT_PROVIDERS,
  DEFAULT_SITE_CONFIG,
} from './core/constants';
import { isProviderAvailable } from './core/logic';
import {
  deleteChatFromFirestore,
  ensureUserProfile,
  loadChatsFromFirestore,
  loadProjectsFromFirestore,
  saveChatToFirestore,
  saveProjectToFirestore,
  registerWithEmailPassword,
  signInWithEmailPassword,
  signOutUser,
  subscribeAuth,
} from './firebase/client';
import type {
  AgentRuntimeState,
  AgentRoleId,
  AIProviderConfig,
  ChatAttachment,
  ChatConversation,
  ChatMessage,
  CoreTask,
  CouncilMessage,
  EffortLevel,
  ExecutionStageInfo,
  ExecutionSummary,
  NetworkParticleEvent,
  OperatingMode,
  SiteConfig,
  TranslationPack,
  WorkspaceProject,
} from './types/apiks';

type NavSection = 'chat' | 'council' | 'projects' | 'tools' | 'statistics' | 'admin';

const INITIAL_CHATS: ChatConversation[] = [
  {
    id: 'chat-welcome-1',
    title: 'Raspredelenije (Task Splitting)',
    folder: 'General',
    mode: 'web_work',
    effort: 'auto',
    pinned: true,
    archived: false,
    updatedAt: new Date().toISOString(),
    messages: [],
  },
  {
    id: 'chat-school-2',
    title: 'Math homework',
    folder: 'School',
    mode: 'school',
    effort: 'high',
    pinned: false,
    archived: false,
    updatedAt: new Date().toISOString(),
    messages: [],
  },
  {
    id: 'chat-coding-3',
    title: 'Website project',
    folder: 'Engineering',
    mode: 'coding',
    effort: 'high',
    pinned: false,
    archived: false,
    updatedAt: new Date().toISOString(),
    messages: [],
  },
];

const CHATS_STORAGE_KEY = 'apiks_chats_v1';
const PROJECTS_STORAGE_KEY = 'apiks_projects_v1';

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>(() =>
    window.location.pathname === '/admin' ? 'admin' : 'chat'
  );
  const [providers, setProviders] = useState<AIProviderConfig[]>(DEFAULT_PROVIDERS);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [languages, setLanguages] = useState<TranslationPack[]>(DEFAULT_LANGUAGES);
  const [spendTotals, setSpendTotals] = useState({ dailySpendUsd: 0, monthlySpendUsd: 0 });

  const [uiLangCode, setUiLangCode] = useState<string>(() => {
    const navLang = navigator.language?.slice(0, 2).toLowerCase();
    return DEFAULT_LANGUAGES.some((l) => l.code === navLang) ? navLang : 'en';
  });
  const [responseLanguage, setResponseLanguage] = useState<string>('Auto-detect');
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);
  const [performanceMode, setPerformanceMode] = useState<boolean>(false);
  const [memoryEnabled, setMemoryEnabled] = useState<boolean>(true);

  const [user, setUser] = useState<User | null>(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [chats, setChats] = useState<ChatConversation[]>(() => {
    try {
      const saved = localStorage.getItem(CHATS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return INITIAL_CHATS;
  });
  const [activeChatId, setActiveChatId] = useState<string>(chats[0]?.id || 'chat-welcome-1');
  const [projects, setProjects] = useState<WorkspaceProject[]>(() => {
    try {
      const saved = localStorage.getItem(PROJECTS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [
      {
        id: 'proj-core-1',
        name: "APIK's Architecture",
        description: 'Collective multi-agent intelligence design and verification',
        mode: 'coding',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [mode, setMode] = useState<OperatingMode>('web_work');
  const [effort, setEffort] = useState<EffortLevel>('auto');
  const [schoolGrade, setSchoolGrade] = useState('High School / University');
  const [schoolStyle, setSchoolStyle] = useState<'short' | 'detailed'>('detailed');

  const [promptInput, setPromptInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isRecording, setIsRecording] = useState(false);

  // Runtime Orchestration State
  const [activeTab, setActiveTab] = useState<ResponseTabId>('final');
  const [chatExpanded, setChatExpanded] = useState(false);
  const [roleOverrides, setRoleOverrides] = useState<Record<string, AgentRoleId[]>>({});
  const [isRunning, setIsRunning] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [liveCouncil, setLiveCouncil] = useState<CouncilMessage[]>([]);
  const [isCouncilPaused, setIsCouncilPaused] = useState(false);
  const pausedRef = useRef(false);
  const [liveTasks, setLiveTasks] = useState<CoreTask[]>([]);
  const [liveStages, setLiveStages] = useState<ExecutionStageInfo[]>([
    { id: 'supervisor', label: 'Supervisor: Ready', role: 'supervisor', status: 'pending' },
    { id: 'distributor', label: 'Distributor: Task splitting', role: 'distributor', status: 'pending' },
    { id: 'workers', label: 'Workers: Parallel execution', role: 'worker', status: 'pending' },
    { id: 'critic', label: 'Critic: Checking for issues', role: 'critic', status: 'pending' },
    { id: 'verifier', label: 'Verifier: Validating results', role: 'verifier', status: 'pending' },
    { id: 'connector', label: 'Connector: Combining answers', role: 'connector', status: 'pending' },
    { id: 'judge', label: 'Judge: Final decision', role: 'judge', status: 'pending' },
  ]);
  const [runtimeMap, setRuntimeMap] = useState<Record<string, AgentRuntimeState>>({});
  const [liveSummary,setLiveSummary] = useState<ExecutionSummary | undefined>();
  useEffect(()=>{
    const timer=window.setInterval(()=>{
      setRuntimeMap(prev=>{
        let next=prev;
        for(const [id,r] of Object.entries(prev)){
          if(r.animation==='losing_connection' && r.retryAt && r.retryAt<=Date.now()){
            if(next===prev)next={...prev};
            next[id]={...r,animation:'idle',currentTask:'Cooldown ended — ready to retry',connected:false,retryAt:undefined,progress:0};
          }
        }
        return next;
      });
    },1000);
    return ()=>window.clearInterval(timer);
  },[]);
  const [particles, setParticles] = useState<NetworkParticleEvent[]>([]);
  const [completionWaveKey, setCompletionWaveKey] = useState(0);
  const [codingFilesOverride, setCodingFilesOverride] = useState<Record<string, string> | undefined>(
    undefined
  );

  // UI Drawers & Modals
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [inspectedAgent, setInspectedAgent] = useState<AIProviderConfig | null>(null);
  useEffect(() => {
    try {
      const raw = user ? localStorage.getItem('apiks.roles.' + user.uid) : null;
      const parsed = raw ? JSON.parse(raw) : {};
      setRoleOverrides(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
    } catch { setRoleOverrides({}); }
  }, [user?.uid]);
  const usageHistory=useMemo(()=>{
    const seen=new Set<string>();
    const records: {at:Date; usage:NonNullable<ExecutionSummary['usage']>}[]=[];
    for(const chat of chats)for(const m of chat.messages){
      const s=m.executionSummary;
      if(!s||s.isDemo||!Array.isArray(s.usage)||seen.has(s.runId))continue;
      seen.add(s.runId); records.push({at:new Date(m.createdAt),usage:s.usage});
    }
    const now=new Date();
    const daily=records.filter(r=>r.at.toDateString()===now.toDateString()).flatMap(r=>r.usage);
    const monthly=records.filter(r=>r.at.getFullYear()===now.getFullYear()&&r.at.getMonth()===now.getMonth()).flatMap(r=>r.usage);
    return {daily,monthly,all:records.flatMap(r=>r.usage)};
  },[chats]);
  const displayedProviders=useMemo(()=>providers.map(p=>{
    const all=usageHistory.all.filter(u=>u.providerId===p.id);
    const daily=usageHistory.daily.filter(u=>u.providerId===p.id);
    const monthly=usageHistory.monthly.filter(u=>u.providerId===p.id);
    const tracked=all.length>0;
    return {...p,roles:Array.isArray(roleOverrides[p.id])?roleOverrides[p.id]:p.roles,
      quota:{...p.quota,...(tracked&&p.quota.quotaSource==='unknown'?{rpdUsed:daily.length,tpdUsed:daily.reduce((n,u)=>n+(u.tokens??0),0),monthlySpentUsd:monthly.reduce((n,u)=>n+(u.estimatedCostUsd??0),0)}:{})},
      stats:tracked?{...p.stats,successfulTasks:all.filter(u=>u.status==='success').length,failedTasks:all.filter(u=>u.status==='error').length,totalTokens:all.reduce((n,u)=>n+(u.tokens??0),0),totalEstimatedCostUsd:all.reduce((n,u)=>n+(u.estimatedCostUsd??0),0),totalActualCostUsd:all.every(u=>u.actualCostUsd!==null)?all.reduce((n,u)=>n+(u.actualCostUsd??0),0):null,avgResponseTimeMs:Math.round(all.reduce((n,u)=>n+u.latencyMs,0)/all.length)}:p.stats};
  }),[providers,roleOverrides,usageHistory]);
  const saveRoles = (id: string, roles: AgentRoleId[]) => {
    if (!user || isRunning) return;
    const valid = roles.filter(r => CORE_ROLES.some(def => def.id === r));
    const next = {...roleOverrides, [id]: [...new Set(valid)]};
    setRoleOverrides(next);
    try { localStorage.setItem('apiks.roles.' + user.uid, JSON.stringify(next)); } catch {}
  };
  useEffect(() => {
    if (!chatExpanded) return;
    const close = (e: KeyboardEvent) => { if(e.key === 'Escape') setChatExpanded(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [chatExpanded]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [notifications, setNotifications] = useState<Array<{ id: string; text: string; time: string }>>([
    { id: 'n1', text: "APIK's CORE initialized with 20 configurable roles.", time: 'Just now' },
  ]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const activePack = useMemo(
    () => languages.find((l) => l.code === uiLangCode) || languages[0],
    [languages, uiLangCode]
  );

  const t = useCallback(
    (key: string, fallback: string) => activePack?.entries?.[key] || fallback,
    [activePack]
  );

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || chats[0],
    [chats, activeChatId]
  );

  const lastAssistantMessage = useMemo(
    () => activeChat?.messages.slice().reverse().find((m) => m.role === 'assistant'),
    [activeChat]
  );

  const fetchBootstrap = useCallback(async () => {
    try {
      const res = await apiFetch('/api/bootstrap');
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('application/json')) return;
      const data = await res.json();
      if (Array.isArray(data.providers)) setProviders(data.providers);
      if (data.siteConfig) setSiteConfig(data.siteConfig);
      if (Array.isArray(data.languages)) setLanguages(data.languages);
      if (data.spendTotals) setSpendTotals(data.spendTotals);
    } catch {
      // keep fallback state (e.g. static Netlify Drop host)
    }
  }, []);

  useEffect(() => {
    fetchBootstrap();
  }, [fetchBootstrap]);

  // Persist chats & projects locally
  useEffect(() => {
    try {
      localStorage.setItem(CHATS_STORAGE_KEY, JSON.stringify(chats));
    } catch {
      // ignore
    }
  }, [chats]);

  useEffect(() => {
    try {
      localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
    } catch {
      // ignore
    }
  }, [projects]);

  // Sync Firebase Auth & Firestore
  useEffect(() => {
    const unsub = subscribeAuth(async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          await ensureUserProfile(firebaseUser, uiLangCode, responseLanguage);
          const remoteChats = await loadChatsFromFirestore(firebaseUser.uid);
          if (remoteChats && remoteChats.length > 0) {
            setChats(remoteChats);
            setActiveChatId(remoteChats[0].id);
          }
          const remoteProjects = await loadProjectsFromFirestore(firebaseUser.uid);
          if (remoteProjects && remoteProjects.length > 0) {
            setProjects(remoteProjects);
          }
        } catch (err) {
          console.warn('Firestore sync notice:', err instanceof Error ? err.message : err);
        }
      }
    });
    return unsub;
  }, []);

  // Apply RTL direction & reduced-motion class on document
  useEffect(() => {
    document.documentElement.dir = activePack?.rtl ? 'rtl' : 'ltr';
  }, [activePack]);

  useEffect(() => {
    const isReduced = reducedMotion || siteConfig.reducedMotion || performanceMode || siteConfig.performanceMode;
    document.documentElement.classList.toggle('reduced-motion', isReduced);
  }, [reducedMotion, performanceMode, siteConfig.reducedMotion, siteConfig.performanceMode]);

  const navigateTo = (nav: NavSection) => {
    setActiveNav(nav);
    setMobileMenuOpen(false);
    const targetPath = nav === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  };

  const addNotification = (text: string) => {
    setNotifications((prev) => [
      { id: `notif-${Date.now()}`, text, time: new Date().toLocaleTimeString() },
      ...prev.slice(0, 14),
    ]);
  };

  const handleEmailAuth = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    setAuthNotice('');
    try {
      if (authMode === 'signup') {
        await registerWithEmailPassword(authEmail, authPassword);
        setAuthPassword('');
        setAuthMode('signin');
        setAuthNotice('Verification email sent. Open the link in your inbox, then sign in here.');
      } else {
        await signInWithEmailPassword(authEmail, authPassword);
        setAuthPassword('');
        setShowAccountModal(false);
        addNotification('Signed in successfully.');
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Authentication failed. Please try again.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleNewChat = (projectId?: string) => {
    const newChat: ChatConversation = {
      id: `chat-${Date.now()}`,
      title: 'New Collective Chat',
      folder: projectId ? 'Project' : 'General',
      projectId,
      mode,
      effort,
      pinned: false,
      archived: false,
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    setChats((prev) => [newChat, ...prev]);
    setActiveChatId(newChat.id);
    setStreamingText('');
    setLiveCouncil([]);
    setLiveTasks([]);
    navigateTo('chat');
  };

  const updateChatAndSync = (updatedChat: ChatConversation) => {
    setChats((prev) => prev.map((c) => (c.id === updatedChat.id ? updatedChat : c)));
    if (user) {
      saveChatToFirestore(user.uid, updatedChat).catch((err) => {
        console.warn('Chat save failed:', err instanceof Error ? err.message : err);
      });
    }
  };

  const handleDeleteChat = (id: string) => {
    setChats((prev) => {
      const filtered = prev.filter((c) => c.id !== id);
      if (activeChatId === id && filtered[0]) setActiveChatId(filtered[0].id);
      return filtered.length > 0 ? filtered : INITIAL_CHATS;
    });
    if (user) {
      deleteChatFromFirestore(id).catch(() => {});
    }
  };

  const handleAttachFiles = async (files: FileList | null) => {
    if (!files) return;
    const loaded: ChatAttachment[] = [];
    for (const file of Array.from(files).slice(0, 5)) {
      const isImage = file.type.startsWith('image/');
      const textContent =
        !isImage && file.size < 120_000 ? await file.text().catch(() => undefined) : undefined;
      loaded.push({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        previewUrl: isImage ? URL.createObjectURL(file) : undefined,
        textContent,
      });
    }
    setAttachments((prev) => [...prev, ...loaded]);
  };

  const handleVoiceInput = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      addNotification('Voice input is not supported in this browser.');
      return;
    }
    if (isRecording) {
      setIsRecording(false);
      return;
    }
    try {
      const recognition = new SpeechRec() as {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      recognition.lang = uiLangCode;
      recognition.interimResults = false;
      recognition.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript || '';
        if (transcript) setPromptInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      };
      recognition.onerror = () => setIsRecording(false);
      recognition.onend = () => setIsRecording(false);
      setIsRecording(true);
      recognition.start();
    } catch {
      setIsRecording(false);
    }
  };

  const stopOrchestration = async () => {
    abortControllerRef.current?.abort();
    if(activeRunId) void apiFetch(`/api/orchestrate/stop/${activeRunId}`, {method:'POST'}).catch(()=>{});
  };

  const executePrompt = async (promptText: string, modeOverride?: OperatingMode) => {
    if (!promptText.trim() || isRunning) return;
    const runMode = modeOverride || mode;
    const runStarted=Date.now();
    const runId = `run-${runStarted}`;
    setLiveSummary(undefined);
    setActiveRunId(runId);
    setIsRunning(true);
    setStreamingText('');
    setLiveCouncil([]);
    setLiveTasks([]);
    setActiveTab('final');
    const retryTimes=new Map<string,number>();
    for(const [id,r] of Object.entries(runtimeMap))if(r.retryAt&&r.retryAt>Date.now())retryTimes.set(id,r.retryAt);
    const skipProviders=()=>[...retryTimes.entries()].filter(([,at])=>at>Date.now()).map(([id])=>id);
    setRuntimeMap(Object.fromEntries(displayedProviders.filter(p=>isProviderAvailable(p)&&p.capabilities.isFreeTier).map(p=>[p.id,retryTimes.has(p.id)?runtimeMap[p.id]:{providerId:p.id,animation:'waiting' as const,currentTask:'Waiting for backend',progress:0,responseTimeMs:0,connected:false}])));
    const applyAgentState=(payload:AgentRuntimeState)=>{
      if(payload.retryAt&&payload.retryAt>Date.now())retryTimes.set(payload.providerId,payload.retryAt);
      else if(payload.animation==='finishing')retryTimes.delete(payload.providerId);
      setRuntimeMap(prev=>({...prev,[payload.providerId]:{...payload,connected:payload.animation==='finishing'}}));
    };
    
    const targetChat = activeChat || INITIAL_CHATS[0];
    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      content: promptText.trim(),
      createdAt: new Date().toISOString(),
      attachments: attachments.length > 0 ? [...attachments] : undefined,
    };

    const nextTitle =
      targetChat.messages.length === 0 ? promptText.trim().slice(0, 46) : targetChat.title;

    const chatWithUser: ChatConversation = {
      ...targetChat,
      title: nextTitle,
      mode: runMode,
      effort,
      updatedAt: new Date().toISOString(),
      messages: [...targetChat.messages, userMsg],
    };
    updateChatAndSync(chatWithUser);
    setAttachments([]);

    const resolvedResponseLang =
      responseLanguage === 'Auto-detect' ? activePack?.name || 'English' : responseLanguage;

    const ctrl = new AbortController();
    abortControllerRef.current = ctrl;

    let finalAnswerAcc = '';
    const councilAcc: CouncilMessage[] = [];

    const baseRequest={runId,prompt:promptText.trim(),mode:runMode,effort,responseLanguage:resolvedResponseLang,schoolGrade,schoolStyle,roleOverrides,attachments:userMsg.attachments?.map(a=>({name:a.name,mimeType:a.mimeType,textContent:a.textContent}))};
    try {
      const res=await apiFetch('/api/orchestrate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...baseRequest,skipProviderIds:skipProviders()}),signal:ctrl.signal});

      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !res.body || !ct.includes('text/event-stream')) {
        if (!siteConfig.demoMode) {
          const responseText = await res.text().catch(() => '');
          let serverDetail = responseText.trim();
          try {
            const parsed = JSON.parse(responseText);
            serverDetail = parsed.error || parsed.message || responseText;
          } catch {
            // Keep plain-text responses; strip HTML from platform error pages.
          }
          serverDetail = serverDetail.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 900);
          if (!serverDetail) {
            serverDetail = res.ok
              ? 'The server returned a successful status but did not provide a readable event stream.'
              : 'The server returned an empty error response.';
          }
          const errorTitle = res.status === 401 || res.status === 403
            ? 'Sign-in required'
            : `Backend error (HTTP ${res.status})`;
          const errorAnswer = `### ${errorTitle}\n\n${serverDetail}\n\nHTTP status: ${res.status}. Content-Type: ${ct || 'missing'}.`;
          const errMap: Record<string, AgentRuntimeState> = {};
          for (const p of providers) {
            if (!p.hasSecret) {
              errMap[p.id] = {
                providerId: p.id,
                animation: 'out_of_quota',
                currentTask: 'ERROR: No API Key',
                progress: 0,
                responseTimeMs: 0,
                connected: false,
              };
            }
          }
          setRuntimeMap(prev=>({...prev,...errMap}));
          const errSummary: ExecutionSummary = {
            runId,
            isDemo: false,
            mode: runMode,
            effort: effort === 'auto' ? 'medium' : effort,
            budgetStrategy: siteConfig.budgetPolicy.strategy,
            stages: liveStages.map((stage, idx) => ({
              ...stage,
              status: idx === 0 ? ('error' as const) : ('skipped' as const),
              detail: idx === 0 ? `HTTP ${res.status}: ${serverDetail.slice(0, 120)}` : undefined,
            })),
            tasks: [],
            totalTokens: 0,
            estimatedCostUsd: 0,
            actualCostUsd: null,
            durationMs: Date.now()-runStarted,
            disagreementsResolved: 0,
            redistributedTasks: 0,
            activeAgentCount: 0,
            warnings: [`Backend request failed with HTTP ${res.status}: ${serverDetail.slice(0, 240)}`],
          };
          const errorMsg: ChatMessage = {
            id: `msg-a-${Date.now()}`,
            role: 'assistant',
            content: errorAnswer,
            createdAt: new Date().toISOString(),
            councilLog: [],
            executionSummary: errSummary,
          };
          setLiveStages(errSummary.stages);
          setStreamingText(errorAnswer);
          setActiveTab('final');
          addNotification(`API request failed: HTTP ${res.status}`);
          updateChatAndSync({
            ...chatWithUser,
            updatedAt: new Date().toISOString(),
            messages: [...chatWithUser.messages, errorMsg],
          });
          setIsRunning(false);
          return;
        }

        const activeWorkers = providers.filter(isProviderAvailable).slice(0, 3);
        const demoAnswer = `### DEMO Simulation\n\n**APIK's CORE** simulated *"${promptText.trim()}"* in **${runMode.replace('_', ' ')}** mode.`;
        const demoSummary: ExecutionSummary = {
          runId,
          isDemo: true,
          mode: runMode,
          effort: effort === 'auto' ? 'medium' : effort,
          budgetStrategy: siteConfig.budgetPolicy.strategy,
          stages: liveStages.map((s) => ({ ...s, status: 'done' as const })),
          tasks: activeWorkers.map((w, idx) => ({
            taskId: `task-${idx + 1}`,
            title: `Part ${String.fromCharCode(65 + idx)} — Core Analysis`,
            assignedAgentId: w.id,
            assignedRole: idx === 0 ? 'worker' : 'researcher',
            dependencies: [],
            expectedOutput: 'Simulated output',
            status: 'completed' as const,
            budget: { maxTokens: 4000, maxCostUsd: 0.02, timeoutMs: 25000 },
          })),
          totalTokens: 0,
          estimatedCostUsd: 0,
          actualCostUsd: null,
          durationMs: 450,
          disagreementsResolved: 0,
          redistributedTasks: 0,
          activeAgentCount: activeWorkers.length,
          warnings: [],
        };
        const assistantMsg: ChatMessage = {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          content: demoAnswer,
          createdAt: new Date().toISOString(),
          councilLog: [],
          executionSummary: demoSummary,
        };
        setLiveStages(demoSummary.stages);
        setLiveTasks(demoSummary.tasks);
        setStreamingText(demoAnswer);
        setActiveTab('final');
        updateChatAndSync({
          ...chatWithUser,
          updatedAt: new Date().toISOString(),
          messages: [...chatWithUser.messages, assistantMsg],
        });
        setIsRunning(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const eventMatch = frame.match(/^event:\s*(.+)$/m);
          const dataMatch = frame.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;
          const eventType = eventMatch[1].trim();
          const payload = JSON.parse(dataMatch[1]);

          if (eventType === 'stage_update') {
            setLiveStages(payload.stages);
          } else if (eventType === 'agent_state') {
            applyAgentState(payload);
          } else if (eventType === 'network_particle') {
            setParticles((prev) => [...prev.slice(-14), payload]);
            setTimeout(() => {
              setParticles((prev) => prev.filter((p) => p.id !== payload.id));
            }, 950);
          } else if (eventType === 'council_message') {
            councilAcc.push(payload);
            if (!pausedRef.current) {
              setLiveCouncil([...councilAcc]);
            }
          } else if (eventType === 'task_update') {
            setLiveTasks(payload.tasks);
          } else if (eventType === 'token_chunk') {
            finalAnswerAcc += payload.text;
            setStreamingText(finalAnswerAcc);
            setActiveTab('final');
          } else if (eventType === 'providers_refresh') {
            setProviders(payload);
          } else if (eventType === 'completion_wave') {
            setCompletionWaveKey((k) => k + 1);
          } else if (eventType === 'error_event') {
            if (!payload.aborted) {
              const errMsg = payload.message || 'API execution error.';
              addNotification(errMsg);
              const errText = `### API Error\n\n${errMsg}`;
              setStreamingText(errText);
              setActiveTab('final');
              updateChatAndSync({
                ...chatWithUser,
                updatedAt: new Date().toISOString(),
                messages: [
                  ...chatWithUser.messages,
                  {
                    id: `msg-a-${Date.now()}`,
                    role: 'assistant',
                    content: errText,
                    createdAt: new Date().toISOString(),
                    councilLog: councilAcc,
                    ...(payload.summary?{executionSummary:payload.summary}:{}),
                  },
                ],
              });
              if(payload.summary)setLiveSummary(payload.summary);
            }
          } else if (eventType === 'complete') {
            let summary:ExecutionSummary=payload.summary;
            let answer=payload.finalAnswer||finalAnswerAcc;
            let combinedCouncil:CouncilMessage[]=payload.councilLog||councilAcc;
            setLiveSummary(summary);
            if(summary.effort==='maximum'&&!summary.isDemo&&summary.activeAgentCount>0&&answer.trim()&&!ctrl.signal.aborted){
              const reviewId=runId+'-review';
              setActiveRunId(reviewId);
              setLiveStages([...summary.stages,{id:'max-review',label:'Maximum: second verification pass',role:'verifier',status:'active'}]);
              setStreamingText(answer+'\n\n---\nMaximum mode: reviewing draft…');
              try{
                const reviewRes=await apiFetch('/api/orchestrate',{method:'POST',headers:{'Content-Type':'application/json'},signal:ctrl.signal,body:JSON.stringify({...baseRequest,runId:reviewId,effort:'maximum',reviewDraft:answer,priorAgentIds:summary.successfulProviderIds||[],skipProviderIds:skipProviders()})});
                if(!reviewRes.ok||!(reviewRes.headers.get('content-type')||'').includes('text/event-stream'))throw Error('Second pass HTTP '+reviewRes.status);
                const body=await reviewRes.text();
                let extra:ExecutionSummary|undefined;
                let revised='';
                let reviewError='';
                const secondCouncil:CouncilMessage[]=[];
                for(const frame of body.split('\n\n')){
                  const event=frame.match(/^event:\s*(.+)$/m)?.[1]?.trim();
                  const raw=frame.match(/^data:\s*(.+)$/m)?.[1];
                  if(!event||!raw)continue;
                  const data=JSON.parse(raw);
                  if(event==='agent_state')applyAgentState(data);
                  else if(event==='providers_refresh')setProviders(data);
                  else if(event==='council_message')secondCouncil.push({...data,id:'review-'+data.id});
                  else if(event==='stage_update')setLiveStages([...summary.stages,...data.stages.map((s:ExecutionStageInfo)=>({...s,id:'review-'+s.id}))]);
                  else if(event==='complete'){extra=data.summary;revised=data.finalAnswer||'';}
                  else if(event==='error_event'){extra=data.summary;reviewError=data.message||'Second verification failed.';}
                }
                if(extra){
                  const ids=[...new Set([...(summary.successfulProviderIds||[]),...(extra.successfulProviderIds||[])])];
                  summary={...summary,stages:[...summary.stages,...extra.stages.map(s=>({...s,id:'review-'+s.id}))],tasks:[...summary.tasks,...extra.tasks.map(t=>({...t,taskId:'review-'+t.taskId}))],usage:[...(summary.usage||[]),...(extra.usage||[])],reportedTokens:(summary.reportedTokens||0)+(extra.reportedTokens||0),estimatedTokens:(summary.estimatedTokens||0)+(extra.estimatedTokens||0),totalTokens:summary.totalTokens+extra.totalTokens,estimatedCostUsd:summary.estimatedCostUsd+extra.estimatedCostUsd,actualCostUsd:summary.actualCostUsd===null||extra.actualCostUsd===null?null:summary.actualCostUsd+extra.actualCostUsd,successfulProviderIds:ids,activeAgentCount:ids.length,redistributedTasks:summary.redistributedTasks+extra.redistributedTasks,warnings:[...summary.warnings,...extra.warnings]};
                }
                combinedCouncil=[...combinedCouncil,...secondCouncil];
                if(revised.trim()&&!reviewError)answer=revised;
                else summary={...summary,warnings:[...summary.warnings,reviewError||'Second review did not return a revised answer. Original answer retained.']};
              }catch(err){
                const detail=ctrl.signal.aborted?'Second review cancelled; draft retained.':(err instanceof Error?err.message:'Second review unavailable')+'; draft retained.';
                summary={...summary,warnings:[...summary.warnings,detail],actualCostUsd:null,stages:[...summary.stages,{id:'max-review',label:'Maximum: second verification pass',role:'verifier',status:'error',detail}]};
              }
            }
            summary={...summary,durationMs:Date.now()-runStarted};
            setLiveSummary(summary);
            setLiveStages(summary.stages);
            setStreamingText(answer);
            const assistantMsg: ChatMessage = {
              id: `msg-a-${Date.now()}`,
              role: 'assistant',
              content: answer,
              createdAt: new Date().toISOString(),
              councilLog: combinedCouncil,
              executionSummary: summary,
            };
            const finalChat: ChatConversation = {
              ...chatWithUser,
              updatedAt: new Date().toISOString(),
              messages: [...chatWithUser.messages, assistantMsg],
            };
            updateChatAndSync(finalChat);
            setLiveCouncil(assistantMsg.councilLog || []);
            setLiveTasks(summary.tasks || []);
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        addNotification(err instanceof Error ? err.message : 'Stream disconnected.');
      }
    } finally {
      setRuntimeMap(prev=>Object.fromEntries(Object.entries(prev).map(([id,r])=>[id,['waiting','thinking','coding','checking_info','connecting_results','recovering'].includes(r.animation)?{...r,animation:r.retryAt&&r.retryAt>Date.now()?'losing_connection' as const:'idle' as const,currentTask:r.retryAt&&r.retryAt>Date.now()?'Cooldown active':'Ready for another request',connected:false,progress:0}:r])));
      setIsRunning(false);
      setActiveRunId(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptInput.trim()) return;
    const text = promptInput.trim();
    setPromptInput('');
    executePrompt(text);
  };

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chats.filter((c) => !q || c.title.toLowerCase().includes(q));
  }, [chats, searchQuery]);

  const activeProvidersCount = providers.filter(p=>isProviderAvailable(p)&&runtimeMap[p.id]?.animation!=='losing_connection').length;
  const totalDailyUsed = usageHistory.daily.length;
  const dailyTokens = usageHistory.daily.reduce((n,u)=>n+(u.tokens??0),0);
  const totalDailyLimit = providers.reduce((s, p) => s + p.quota.rpdLimit, 0);
  const dailyUsagePct =
    totalDailyLimit > 0 && providers.filter(isProviderAvailable).every(p=>p.quota.rpdLimit>0&&p.quota.quotaSource==='verified') ? Math.min(100, Math.round((totalDailyUsed / totalDailyLimit) * 100)) : null;

  const modeButtons: Array<{ id: OperatingMode; label: string; icon: React.ReactNode }> = [
    { id: 'web_work', label: t('mode_web_work', 'Web & Work'), icon: <Briefcase className="w-4 h-4" /> },
    { id: 'school', label: t('mode_school', 'School'), icon: <BookOpen className="w-4 h-4" /> },
    {
      id: 'max_correctness',
      label: t('mode_max_correctness', 'Maximum Correctness'),
      icon: <Target className="w-4 h-4" />,
    },
    { id: 'coding', label: t('mode_coding', 'Coding'), icon: <Code2 className="w-4 h-4" /> },
  ];

  const effortOptions: Array<{ id: EffortLevel; label: string; icon: React.ReactNode }> = [
    { id: 'instant', label: 'Instant', icon: <Zap className="w-3.5 h-3.5" /> },
    { id: 'low', label: 'Low', icon: <Gauge className="w-3.5 h-3.5" /> },
    { id: 'medium', label: 'Medium', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'high', label: 'High', icon: <Cpu className="w-3.5 h-3.5" /> },
    { id: 'maximum', label: 'Maximum', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
    { id: 'auto', label: 'AUTO', icon: <Sparkles className="w-3.5 h-3.5" /> },
  ];

  return (
    <div
      className="min-h-screen overflow-x-hidden bg-[#050507] text-[#F5F5F7] flex flex-col relative"
      style={{
        fontFamily: `-apple-system, BlinkMacSystemFont, 'SF Pro Text', '${siteConfig.fontFamily}', system-ui, sans-serif`,
      }}
    >
      <ParticleBackground
        enabled={siteConfig.animationsEnabled && !performanceMode}
        reducedMotion={reducedMotion || siteConfig.reducedMotion}
        density={siteConfig.particleDensity}
      />

      {/* TOP NAVIGATION */}
      <header className="sticky top-0 z-40 h-14 bg-[#070709]/80 backdrop-blur-2xl border-b border-white/[0.08] px-4 lg:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle workspace sidebar"
            className="lg:hidden p-2 rounded-lg text-neutral-300 hover:bg-neutral-800"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => navigateTo('chat')}
            className="flex items-center gap-2.5 text-left shrink-0"
          >
            <ApiksBrandLogo size={30} />
            <div>
              <div className="font-display font-extrabold text-base leading-none text-white">
                {siteConfig.siteName}
              </div>
              <div className="hidden sm:block text-[10px] text-neutral-400 leading-tight mt-0.5">
                {siteConfig.siteSubtitle}
              </div>
            </div>
          </button>
        </div>

        {/* Center Primary Nav */}
        <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-1.5">
          {[
            { id: 'chat' as NavSection, label: t('nav_chat', 'Chat'), icon: <MessageSquare className="w-4 h-4" /> },
            { id: 'council' as NavSection, label: t('nav_council', 'AI Council'), icon: <Bot className="w-4 h-4" /> },
            { id: 'projects' as NavSection, label: t('nav_projects', 'Projects'), icon: <Layers className="w-4 h-4" /> },
            { id: 'tools' as NavSection, label: t('nav_tools', 'Tools'), icon: <Wrench className="w-4 h-4" /> },
            { id: 'statistics' as NavSection, label: t('nav_statistics', 'Statistics'), icon: <BarChart3 className="w-4 h-4" /> },
            { id: 'admin' as NavSection, label: t('nav_admin', 'Admin'), icon: <Settings className="w-4 h-4" /> },
          ].map((item) => {
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#FFD600] text-black'
                    : 'text-neutral-300 hover:text-white hover:bg-neutral-800/70 border border-transparent hover:border-neutral-700'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Utility Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 bg-[#141414] border border-neutral-800 rounded-lg px-2 py-1">
            <Globe className="w-3.5 h-3.5 text-[#FFD600]" aria-hidden="true" />
            <select
              aria-label="Interface language"
              value={uiLangCode}
              onChange={(e) => setUiLangCode(e.target.value)}
              className="bg-transparent text-xs text-white focus:outline-none cursor-pointer"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-[#141414] text-white">
                  {lang.nativeName}
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowNotifications((v) => !v)}
              aria-label="Notifications"
              className="p-2 rounded-lg bg-[#141414] border border-neutral-800 text-neutral-300 hover:text-white hover:border-[#FFD600]/50"
            >
              <Bell className="w-4 h-4" />
            </button>
            {showNotifications && (
              <div className="absolute right-0 mt-2 w-72 rounded-xl border border-neutral-800 bg-[#141414] shadow-xl p-3 space-y-2 z-50">
                <div className="flex items-center justify-between text-xs font-semibold text-white">
                  <span>Notifications</span>
                  <button
                    type="button"
                    onClick={() => setShowNotifications(false)}
                    className="text-neutral-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {notifications.map((n) => (
                    <div key={n.id} className="rounded-lg bg-[#090909] p-2 text-[11px] text-neutral-300">
                      <div>{n.text}</div>
                      <div className="text-[10px] text-neutral-500 mt-0.5">{n.time}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowAccountModal(true)}
            aria-label="Account and visual settings"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#141414] border border-[#FFD600]/40 text-xs font-semibold text-white hover:border-[#FFD600] whitespace-nowrap shrink-0"
          >
            <UserCircle2 className="w-4 h-4 text-[#FFD600]" />
            <span className="hidden sm:inline">{user ? user.displayName?.split(' ')[0] : 'Account'}</span>
          </button>
        </div>
      </header>

      {/* Mobile Nav Strip */}
      <div className="md:hidden flex items-center gap-1.5 overflow-x-auto px-3 py-2 border-b border-neutral-800 bg-[#0D0D0D]">
        {(['chat', 'council', 'projects', 'tools', 'statistics', 'admin'] as NavSection[]).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => navigateTo(id)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize whitespace-nowrap shrink-0 ${
              activeNav === id ? 'bg-[#FFD600] text-black' : 'bg-[#141414] text-neutral-300'
            }`}
          >
            {id === 'council' ? 'AI Council' : id}
          </button>
        ))}
      </div>

      {/* MAIN BODY */}
      <div className="relative z-10 flex-1 max-w-[1840px] w-full mx-auto px-4 lg:px-6 py-4">
        {activeNav === 'admin' ? (
          <AdminPanel
            onRefreshBootstrap={fetchBootstrap}
            onCloseAdmin={() => navigateTo('chat')}
            totalLocalChats={chats.length}
            userEmail={user?.email}
          />
        ) : activeNav === 'council' ? (
          <CouncilTheaterView
            councilLog={liveCouncil.length > 0 ? liveCouncil : lastAssistantMessage?.councilLog || []}
            providers={providers}
            isRunning={isRunning}
            isPaused={isCouncilPaused}
            onTogglePause={() => {
              const next = !isCouncilPaused;
              setIsCouncilPaused(next);
              pausedRef.current = next;
            }}
            onStop={stopOrchestration}
            onLaunchCouncilPrompt={(topic) => {
              navigateTo('chat');
              setActiveTab('council');
              executePrompt(topic, 'max_correctness');
            }}
          />
        ) : activeNav === 'projects' ? (
          <ProjectsView
            projects={projects}
            onCreateProject={(name, description, projMode) => {
              const proj: WorkspaceProject = {
                id: `proj-${Date.now()}`,
                name,
                description,
                mode: projMode,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              };
              setProjects((prev) => [proj, ...prev]);
              if (user) saveProjectToFirestore(user.uid, proj).catch(() => {});
            }}
            onDeleteProject={(id) => setProjects((prev) => prev.filter((p) => p.id !== id))}
            onSelectProject={(id) => handleNewChat(id)}
          />
        ) : activeNav === 'tools' ? (
          <ToolsView
            codingFiles={codingFilesOverride || lastAssistantMessage?.executionSummary?.codingFiles}
            onNotify={addNotification}
          />
        ) : activeNav === 'statistics' ? (
          <StatisticsView
            providers={displayedProviders}
            dailySpendUsd={usageHistory.daily.reduce((n,u)=>n+(u.estimatedCostUsd??0),0)}
            monthlySpendUsd={usageHistory.monthly.reduce((n,u)=>n+(u.estimatedCostUsd??0),0)}
          />
        ) : (
          /* CHAT & CORE COMMAND CENTER (Full HD Apple Pro Max 3-Column Layout) */
          <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_300px] gap-4 items-start">
            {/* LEFT SIDEBAR */}
            <aside
              className={`${
                mobileMenuOpen ? 'block' : 'hidden'
              } lg:block rounded-[24px] apple-glass p-3.5 space-y-4`}
            >
              <button
                type="button"
                onClick={() => handleNewChat()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#FFD600] text-black font-display font-bold text-sm hover:bg-[#FFF59D] transition-all shadow-sm"
              >
                <Plus className="w-4 h-4" />
                {t('new_chat', 'New Chat')}
              </button>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('search_chats', 'Search chats...')}
                  aria-label="Search conversations"
                  className="w-full rounded-xl bg-black/55 border border-white/[0.08] pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#FFD600]"
                />
              </div>

              {/* Chat History */}
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                <div className="text-[11px] font-semibold text-neutral-400 px-1">
                  {t('conversations', 'Conversations')}
                </div>
                {filteredChats.map((chat) => {
                  const selected = chat.id === activeChat?.id;
                  return (
                    <div
                      key={chat.id}
                      className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs transition-colors ${
                        selected
                          ? 'bg-[#FFD600]/15 border border-[#FFD600]/50 text-[#FFF59D]'
                          : 'hover:bg-neutral-800/70 text-neutral-300 border border-transparent'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveChatId(chat.id);
                          setMode(chat.mode);
                          setEffort(chat.effort);
                          setMobileMenuOpen(false);
                        }}
                        className="flex-1 text-left truncate font-medium"
                      >
                        {chat.title}
                      </button>
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            updateChatAndSync({ ...chat, pinned: !chat.pinned })
                          }
                          aria-label={`Pin ${chat.title}`}
                          className={`p-1 rounded hover:text-[#FFD600] ${
                            chat.pinned ? 'text-[#FFD600]' : 'text-neutral-500'
                          }`}
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const renamed = window.prompt('Rename conversation:', chat.title);
                            if (renamed?.trim()) {
                              updateChatAndSync({ ...chat, title: renamed.trim() });
                            }
                          }}
                          aria-label={`Rename ${chat.title}`}
                          className="p-1 rounded text-neutral-500 hover:text-white"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateChatAndSync({ ...chat, archived: !chat.archived })
                          }
                          aria-label={`Archive ${chat.title}`}
                          className={`p-1 rounded hover:text-[#FFD600] ${
                            chat.archived ? 'text-[#FFD600]' : 'text-neutral-500'
                          }`}
                        >
                          <Archive className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteChat(chat.id)}
                          aria-label={`Delete ${chat.title}`}
                          className="p-1 rounded text-neutral-500 hover:text-[#FF3030]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Operating Modes */}
              <div className="space-y-1.5 pt-2 border-t border-neutral-800">
                <div className="text-xs font-display font-bold text-[#FFD600] px-1">
                  {t('modes', 'Modes')}
                </div>
                {modeButtons.map((m) => {
                  const active = mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMode(m.id)}
                      className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#090909] border border-[#FFD600] text-white'
                          : 'text-neutral-300 hover:bg-neutral-800/70 border border-transparent'
                      }`}
                    >
                      <span className={active ? 'text-[#FFD600]' : 'text-neutral-400'}>{m.icon}</span>
                      <span className="truncate">{m.label}</span>
                    </button>
                  );
                })}

                {mode === 'school' && (
                  <div className="rounded-xl bg-[#090909] border border-neutral-800 p-2.5 space-y-2 text-[11px]">
                    <select
                      aria-label="School grade level"
                      value={schoolGrade}
                      onChange={(e) => setSchoolGrade(e.target.value)}
                      className="w-full rounded bg-[#141414] border border-neutral-800 px-2 py-1 text-white"
                    >
                      <option>Middle School (Grades 6–8)</option>
                      <option>High School / University</option>
                      <option>Olympiad / Advanced STEM</option>
                    </select>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setSchoolStyle('short')}
                        className={`flex-1 py-1 rounded ${
                          schoolStyle === 'short' ? 'bg-[#FFD600] text-black font-semibold' : 'bg-[#141414] text-neutral-300'
                        }`}
                      >
                        Short
                      </button>
                      <button
                        type="button"
                        onClick={() => setSchoolStyle('detailed')}
                        className={`flex-1 py-1 rounded ${
                          schoolStyle === 'detailed' ? 'bg-[#FFD600] text-black font-semibold' : 'bg-[#141414] text-neutral-300'
                        }`}
                      >
                        Detailed
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Effort Selection */}
              <div className="space-y-1.5 pt-2 border-t border-neutral-800">
                <div className="text-xs font-display font-bold text-[#FFD600] px-1">
                  {t('effort', 'Effort')}
                </div>
                {effortOptions.map((opt) => {
                  const active = effort === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEffort(opt.id)}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#090909] border border-[#FFD600] text-white'
                          : 'text-neutral-300 hover:bg-neutral-800/70 border border-transparent'
                      }`}
                    >
                      <span className={active ? 'text-[#FFD600]' : 'text-neutral-400'}>{opt.icon}</span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* API Usage Summary */}
              <div className="pt-2.5 border-t border-white/[0.08] space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-neutral-400">
                  <span>{t('api_usage_today', 'API usage (today)')}</span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      activeProvidersCount === 0 ? 'text-[#FF453A]' : 'text-white'
                    }`}
                  >
                    {activeProvidersCount === 0
                      ? 'ERROR'
                      : dailyUsagePct !== null
                        ? `${dailyUsagePct}%`
                        : `${totalDailyUsed} reqs`}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-black/70 border border-white/[0.08] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      activeProvidersCount === 0 ? 'bg-[#FF453A]/70' : 'bg-[#FFD600]'
                    }`}
                    style={{
                      width: `${
                        activeProvidersCount === 0
                          ? 100
                          : dailyUsagePct !== null
                            ? dailyUsagePct
                            : 0
                      }%`,
                    }}
                  />
                </div>
                <div className="text-[10px] font-mono tabular-nums text-neutral-500 text-right">
                  {activeProvidersCount === 0
                    ? t('error_no_key', 'ERROR · No API Key')
                    : totalDailyLimit > 0
                      ? `${totalDailyUsed.toLocaleString()} / ${totalDailyLimit.toLocaleString()} reqs`
                      : `${totalDailyUsed.toLocaleString()} attempts · ${dailyTokens.toLocaleString()} known/est. tokens`}
                </div>
              </div>
            </aside>

            {/* CENTRAL AREA */}
            <main className={chatExpanded ? "fixed inset-3 z-[60] bg-[#090909] border border-[#FFD600]/40 rounded-2xl p-4 flex flex-col gap-3 overflow-hidden shadow-2xl" : "space-y-3.5 min-w-0"}>
              {!chatExpanded && <CoreNetworkHub
                providers={displayedProviders}
                runtimeMap={runtimeMap}
                particles={particles}
                isRunning={isRunning}
                completionWaveKey={completionWaveKey}
                isDemo={siteConfig.demoMode}
                onInspectAgent={(p) => setInspectedAgent(p)}
                t={t}
              />}

              <ResponseTabs
                activeTab={activeTab}
                onTabChange={setActiveTab}
                messages={activeChat?.messages || []}
                chatId={activeChatId}
                expanded={chatExpanded}
                onExpand={() => setChatExpanded(v => !v)}
                streamingText={streamingText}
                lastAssistantMessage={lastAssistantMessage}
                liveSummary={liveSummary}
                liveCouncil={liveCouncil}
                liveTasks={liveTasks}
                isRunning={isRunning}
                isCouncilPaused={isCouncilPaused}
                onToggleCouncilPause={() => {
                  const next = !isCouncilPaused;
                  setIsCouncilPaused(next);
                  pausedRef.current = next;
                }}
                onRegenerate={() => {
                  const lastUser = activeChat?.messages.slice().reverse().find((m) => m.role === 'user');
                  if (lastUser) executePrompt(lastUser.content);
                }}
                onBranchChat={() => {
                  if (!activeChat) return;
                  const branched: ChatConversation = {
                    ...activeChat,
                    id: `chat-branch-${Date.now()}`,
                    title: `${activeChat.title} (Branch)`,
                    updatedAt: new Date().toISOString(),
                  };
                  setChats((prev) => [branched, ...prev]);
                  setActiveChatId(branched.id);
                }}
                onExportChat={() => {
                  if (!activeChat) return;
                  const blob = new Blob([JSON.stringify(activeChat, null, 2)], {
                    type: 'application/json',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${activeChat.id}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                onOpenCodingFiles={(files) => {
                  setCodingFilesOverride(files);
                  navigateTo('tools');
                }}
                t={t}
              />

              {/* Bottom Chat Composer */}
              <form
                onSubmit={handleSubmit}
                className="rounded-[22px] apple-glass-gold p-2.5 space-y-2 shrink-0"
              >
                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 px-1">
                    {attachments.map((a) => (
                      <div
                        key={a.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#090909] border border-neutral-800 text-xs text-neutral-200"
                      >
                        <span className="truncate max-w-[140px]">{a.name}</span>
                        <button
                          type="button"
                          onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))}
                          aria-label={`Remove ${a.name}`}
                          className="text-neutral-400 hover:text-[#FF3030]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => handleAttachFiles(e.target.files)}
                  />
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => handleAttachFiles(e.target.files)}
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Attach file"
                    className="p-2 rounded-xl bg-[#090909] border border-neutral-800 text-neutral-300 hover:text-[#FFD600]"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    aria-label="Upload image"
                    className="p-2 rounded-xl bg-[#090909] border border-neutral-800 text-neutral-300 hover:text-[#FFD600]"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>

                  <input
                    type="text"
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    placeholder={t('ask_anything', 'Ask anything...')}
                    aria-label="Prompt input"
                    className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-sm text-white placeholder:text-neutral-500 focus:outline-none"
                  />

                  <select
                    aria-label="Quick mode selector"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as OperatingMode)}
                    className="hidden sm:block rounded-lg bg-[#090909] border border-neutral-800 px-2 py-1.5 text-xs text-neutral-200"
                  >
                    <option value="web_work">Web & Work</option>
                    <option value="school">School</option>
                    <option value="max_correctness">Max Correctness</option>
                    <option value="coding">Coding</option>
                  </select>

                  <select
                    aria-label="Quick effort selector"
                    value={effort}
                    onChange={(e) => setEffort(e.target.value as EffortLevel)}
                    className="hidden sm:block rounded-lg bg-[#090909] border border-neutral-800 px-2 py-1.5 text-xs text-[#FFD600]"
                  >
                    <option value="instant">Instant</option>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="maximum">Maximum</option>
                    <option value="auto">AUTO</option>
                  </select>

                  <button
                    type="button"
                    onClick={handleVoiceInput}
                    aria-label={isRecording ? 'Stop voice input' : 'Start voice input'}
                    className={`p-2 rounded-xl border ${
                      isRecording
                        ? 'bg-[#FF3030]/20 border-[#FF3030] text-[#FF3030]'
                        : 'bg-[#090909] border-neutral-800 text-neutral-300 hover:text-[#FFD600]'
                    }`}
                  >
                    {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>

                  {isRunning ? (
                    <button
                      type="button"
                      onClick={stopOrchestration}
                      aria-label="Stop generation"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF3030] text-white font-semibold text-xs hover:bg-red-600"
                    >
                      <Square className="w-3.5 h-3.5" />
                      {t('stop', 'Stop')}
                    </button>
                  ) : (
                    <button
                      type="submit"
                      aria-label="Send prompt"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FFD600] text-black font-semibold text-xs hover:bg-[#FFF59D]"
                    >
                      <Send className="w-4 h-4" />
                      <span className="hidden sm:inline">{t('send', 'Send')}</span>
                    </button>
                  )}
                </div>
              </form>
            </main>

            {/* RIGHT SIDEBAR */}
            <aside className="space-y-3.5">
              {/* Current Task Pipeline */}
              <section className="rounded-[24px] apple-glass p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-xs text-[#FFD600]">
                    {t('current_task', 'Current Task')}
                  </h3>
                  <span className="font-mono text-[11px] text-neutral-400">
                    {isRunning ? t('executing', 'Executing') : t('standby', 'Standby')}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {liveStages.map((st) => (
                    <div key={st.id} className="flex items-start gap-2 text-xs">
                      {st.status === 'done' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#35D96B] mt-0.5 shrink-0" />
                      ) : st.status === 'error' ? (
                        <X className="w-3.5 h-3.5 text-[#FF453A] mt-0.5 shrink-0" />
                      ) : st.status === 'active' ? (
                        <Sparkles className="w-3.5 h-3.5 text-[#FFD600] mt-0.5 shrink-0" />
                      ) : (
                        <span className="w-2.5 h-2.5 rounded-full border border-neutral-600 mt-1 ml-0.5 mr-0.5 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div
                          className={
                            st.status === 'error'
                              ? 'text-[#FF453A] font-semibold'
                              : st.status === 'active'
                                ? 'text-[#FFD600] font-semibold'
                                : st.status === 'done'
                                  ? 'text-neutral-200'
                                  : 'text-neutral-500'
                          }
                        >
                          {st.label}
                        </div>
                        {st.detail && (
                          <div className="text-[10px] text-neutral-400 truncate">{st.detail}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Task Overview */}
              <section className="rounded-[24px] apple-glass p-4 space-y-2 text-xs">
                <h3 className="font-display font-bold text-xs text-[#FFD600]">
                  {t('task_overview', 'Task Overview')}
                </h3>
                <div className="space-y-1.5 font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-neutral-400">{t('subtasks', 'Subtasks')}</span>
                    <span className="text-white">{liveTasks.length || lastAssistantMessage?.executionSummary?.tasks.length || 0}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">{t('active_ais', 'Connected AIs')}</span>
                    <span className={activeProvidersCount === 0 ? 'text-[#FF453A]' : 'text-[#35D96B]'}>
                      {activeProvidersCount} / {providers.length}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">{t('mode_label', 'Mode')}</span>
                    <span className="text-white capitalize">{mode.replace('_', ' ')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">{t('effort_label', 'Effort')}</span>
                    <span className="text-[#FFD600] uppercase">{effort}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">{t('est_cost', 'Est. Cost')}</span>
                    <span className="text-[#35D96B]">
                      {(isRunning?liveSummary:lastAssistantMessage?.executionSummary) ? '
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">{t('core_roles', 'CORE Roles')}</span>
                    <span className="text-white">{CORE_ROLES.length}</span>
                  </div>
                </div>
              </section>

              {/* AI Status Quota Bars */}
              <section className="rounded-[24px] apple-glass p-4 space-y-2.5 text-xs">
                <h3 className="font-display font-bold text-xs text-[#FFD600]">
                  {t('ai_status', 'AI Status (API)')}
                </h3>
                <div className="space-y-2">
                  {displayedProviders.map((p) => {
                    const failed = runtimeMap[p.id]?.animation === 'losing_connection';
                    const available = isProviderAvailable(p) && !failed;
                    const pct = p.quota.remainingPct;
                    const barColor = !available
                      ? 'bg-[#FF453A]/75'
                      : pct === null
                        ? 'bg-[#35D96B]'
                        : pct <= 20
                          ? 'bg-[#FF3030]'
                          : pct <= 50
                            ? 'bg-[#FFF59D]'
                            : 'bg-[#FFD600]';
                    const statusText = runtimeMap[p.id]?.retryAt ? 'WAIT' : runtimeMap[p.id]?.animation==='idle'&&!runtimeMap[p.id]?.connected ? 'READY' : !available
                      ? 'ERR'
                      : p.quota.rpdLimit > 0 && pct !== null
                        ? `${pct}%`
                        : p.stats.successfulTasks > 0 ? 'OK' : 'SET';
                    const barWidth = !available ? 100 : pct === null ? 100 : pct;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setInspectedAgent(p)}
                        className="w-full text-left flex items-center gap-2 hover:bg-white/[0.06] rounded-xl p-1.5 transition-colors"
                      >
                        <ProviderLogo protocol={p.protocol} size={14} />
                        <span className="w-28 truncate text-neutral-200 font-medium">{p.name}</span>
                        <div className="flex-1 h-2 rounded-full bg-black/75 border border-white/[0.08] overflow-hidden">
                          <div
                            className={`h-full ${barColor}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <span
                          className={`w-11 text-right font-mono tabular-nums font-semibold ${
                            !available ? 'text-[#FF453A]' : pct === null ? 'text-[#35D96B]' : 'text-neutral-300'
                          }`}
                        >
                          {statusText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </aside>
          </div>
        )}
      </div>

      <footer className="relative z-10 border-t border-neutral-800/80 px-4 py-2.5 text-center text-[11px] text-neutral-500">
        {siteConfig.footerText}
      </footer>

      {/* Agent Inspector Modal */}
      <AgentInspectorModal provider={displayedProviders.find(p => p.id === inspectedAgent?.id) || null} runtime={inspectedAgent ? runtimeMap[inspectedAgent.id] : undefined} onClose={() => setInspectedAgent(null)} canEdit={!!user && !isRunning} onSaveRoles={saveRoles} />

      {/* Account & Visual Preferences Modal */}
      {showAccountModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Account and visual preferences"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full rounded-2xl border border-[#FFD600]/40 bg-[#141414] p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-white">
                Account & Accessibility Settings
              </h3>
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#090909] border border-neutral-800 p-3.5 space-y-2">
              {user ? (
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">{user.displayName}</div>
                    <div className="text-neutral-400">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => signOutUser()}
                    className="px-3 py-1.5 rounded-lg bg-neutral-800 text-neutral-200 hover:text-white"
                  >
                    Sign Out
                  </button>
                </div>
              ) : (
                <form onSubmit={handleEmailAuth} className="space-y-3">
                  <p className="text-neutral-400">
                    Sign in with email and password. This avoids the Google OAuth restriction on this free Starter Tier project.
                  </p>
                  <label className="block text-neutral-300">
                    Email
                    <input
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(event) => setAuthEmail(event.target.value)}
                      className="mt-1 w-full rounded-lg bg-[#141414] border border-neutral-700 px-3 py-2 text-white outline-none focus:border-[#FFD600]"
                      placeholder="you@example.com"
                    />
                  </label>
                  <label className="block text-neutral-300">
                    Password
                    <input
                      type="password"
                      autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                      minLength={6}
                      required
                      value={authPassword}
                      onChange={(event) => setAuthPassword(event.target.value)}
                      className="mt-1 w-full rounded-lg bg-[#141414] border border-neutral-700 px-3 py-2 text-white outline-none focus:border-[#FFD600]"
                      placeholder="At least 6 characters"
                    />
                  </label>
                  {authError && <p role="alert" className="text-red-400">{authError}</p>}
                  {authNotice && <p role="status" className="text-yellow-300">{authNotice}</p>}
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full px-3.5 py-2 rounded-lg bg-[#FFD600] text-black font-semibold disabled:opacity-50"
                  >
                    {authBusy ? 'Please wait…' : authMode === 'signup' ? 'Create account & send verification' : 'Sign in with email'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
                      setAuthError('');
                      setAuthNotice('');
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-neutral-800 text-neutral-200 hover:text-white"
                  >
                    {authMode === 'signin' ? 'Create a new account' : 'I already have an account'}
                  </button>
                </form>
              )}
            </div>

            <div className="space-y-3">
              <label className="block text-neutral-300">
                Response Language (Separate from UI Language)
                <select
                  value={responseLanguage}
                  onChange={(e) => setResponseLanguage(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
                >
                  <option value="Auto-detect">Auto-detect</option>
                  {languages.map((l) => (
                    <option key={l.code} value={l.name}>
                      {l.name} ({l.nativeName})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center justify-between text-neutral-200">
                <span>Reduced Motion Mode</span>
                <input
                  type="checkbox"
                  checked={reducedMotion}
                  onChange={(e) => setReducedMotion(e.target.checked)}
                  className="accent-[#FFD600]"
                />
              </label>

              <label className="flex items-center justify-between text-neutral-200">
                <span>Performance Mode (Disable Particles)</span>
                <input
                  type="checkbox"
                  checked={performanceMode}
                  onChange={(e) => setPerformanceMode(e.target.checked)}
                  className="accent-[#FFD600]"
                />
              </label>

              <label className="flex items-center justify-between text-neutral-200">
                <span>Conversation Memory Manager</span>
                <input
                  type="checkbox"
                  checked={memoryEnabled}
                  onChange={(e) => setMemoryEnabled(e.target.checked)}
                  className="accent-[#FFD600]"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
+(isRunning?liveSummary:lastAssistantMessage?.executionSummary)!.estimatedCostUsd.toFixed(4)+' est.' : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">{t('core_roles', 'CORE Roles')}</span>
                    <span className="text-white">{CORE_ROLES.length}</span>
                  </div>
                </div>
              </section>

              {/* AI Status Quota Bars */}
              <section className="rounded-[24px] apple-glass p-4 space-y-2.5 text-xs">
                <h3 className="font-display font-bold text-xs text-[#FFD600]">
                  {t('ai_status', 'AI Status (API)')}
                </h3>
                <div className="space-y-2">
                  {providers.map((p) => {
                    const failed = runtimeMap[p.id]?.animation === 'losing_connection';
                    const available = isProviderAvailable(p) && !failed;
                    const pct = p.quota.remainingPct;
                    const barColor = !available
                      ? 'bg-[#FF453A]/75'
                      : pct === null
                        ? 'bg-[#35D96B]'
                        : pct <= 20
                          ? 'bg-[#FF3030]'
                          : pct <= 50
                            ? 'bg-[#FFF59D]'
                            : 'bg-[#FFD600]';
                    const statusText = !available
                      ? 'ERR'
                      : p.quota.rpdLimit > 0 && pct !== null
                        ? `${pct}%`
                        : p.stats.successfulTasks > 0 ? 'OK' : 'SET';
                    const barWidth = !available ? 100 : pct === null ? 100 : pct;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setInspectedAgent(p)}
                        className="w-full text-left flex items-center gap-2 hover:bg-white/[0.06] rounded-xl p-1.5 transition-colors"
                      >
                        <ProviderLogo protocol={p.protocol} size={14} />
                        <span className="w-28 truncate text-neutral-200 font-medium">{p.name}</span>
                        <div className="flex-1 h-2 rounded-full bg-black/75 border border-white/[0.08] overflow-hidden">
                          <div
                            className={`h-full ${barColor}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <span
                          className={`w-11 text-right font-mono tabular-nums font-semibold ${
                            !available ? 'text-[#FF453A]' : pct === null ? 'text-[#35D96B]' : 'text-neutral-300'
                          }`}
                        >
                          {statusText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </aside>
          </div>
        )}
      </div>

      <footer className="relative z-10 border-t border-neutral-800/80 px-4 py-2.5 text-center text-[11px] text-neutral-500">
        {siteConfig.footerText}
      </footer>

      {/* Agent Inspector Modal */}
      <AgentInspectorModal provider={displayedProviders.find(p => p.id === inspectedAgent?.id) || null} runtime={inspectedAgent ? runtimeMap[inspectedAgent.id] : undefined} onClose={() => setInspectedAgent(null)} canEdit={!!user && !isRunning} onSaveRoles={saveRoles} />

      {/* Account & Visual Preferences Modal */}
      {showAccountModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Account and visual preferences"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full rounded-2xl border border-[#FFD600]/40 bg-[#141414] p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-white">
                Account & Accessibility Settings
              </h3>
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="p-1 text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#090909] border border-neutral-800 p-3.5 space-y-2">
              {user ? (
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">{user.displayName}</div>
                    <div className="text-neutral-400">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => signOutUser()}
                    className="px-3 py-1.5 rounded-lg bg-neutral-800 text-neutral-200 hover:text-white"
                  >
                    Sign Out
                  </button>
                </div>
              ) : (
                <form onSubmit={handleEmailAuth} className="space-y-3">
                  <p className="text-neutral-400">
                    Sign in with email and password. This avoids the Google OAuth restriction on this free Starter Tier project.
                  </p>
                  <label className="block text-neutral-300">
                    Email
                    <input
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(event) => setAuthEmail(event.target.value)}
                      className="mt-1 w-full rounded-lg bg-[#141414] border border-neutral-700 px-3 py-2 text-white outline-none focus:border-[#FFD600]"
                      placeholder="you@example.com"
                    />
                  </label>
                  <label className="block text-neutral-300">
                    Password
                    <input
                      type="password"
                      autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                      minLength={6}
                      required
                      value={authPassword}
                      onChange={(event) => setAuthPassword(event.target.value)}
                      className="mt-1 w-full rounded-lg bg-[#141414] border border-neutral-700 px-3 py-2 text-white outline-none focus:border-[#FFD600]"
                      placeholder="At least 6 characters"
                    />
                  </label>
                  {authError && <p role="alert" className="text-red-400">{authError}</p>}
                  {authNotice && <p role="status" className="text-yellow-300">{authNotice}</p>}
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full px-3.5 py-2 rounded-lg bg-[#FFD600] text-black font-semibold disabled:opacity-50"
                  >
                    {authBusy ? 'Please wait…' : authMode === 'signup' ? 'Create account & send verification' : 'Sign in with email'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
                      setAuthError('');
                      setAuthNotice('');
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-neutral-800 text-neutral-200 hover:text-white"
                  >
                    {authMode === 'signin' ? 'Create a new account' : 'I already have an account'}
                  </button>
                </form>
              )}
            </div>

            <div className="space-y-3">
              <label className="block text-neutral-300">
                Response Language (Separate from UI Language)
                <select
                  value={responseLanguage}
                  onChange={(e) => setResponseLanguage(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
                >
                  <option value="Auto-detect">Auto-detect</option>
                  {languages.map((l) => (
                    <option key={l.code} value={l.name}>
                      {l.name} ({l.nativeName})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center justify-between text-neutral-200">
                <span>Reduced Motion Mode</span>
                <input
                  type="checkbox"
                  checked={reducedMotion}
                  onChange={(e) => setReducedMotion(e.target.checked)}
                  className="accent-[#FFD600]"
                />
              </label>

              <label className="flex items-center justify-between text-neutral-200">
                <span>Performance Mode (Disable Particles)</span>
                <input
                  type="checkbox"
                  checked={performanceMode}
                  onChange={(e) => setPerformanceMode(e.target.checked)}
                  className="accent-[#FFD600]"
                />
              </label>

              <label className="flex items-center justify-between text-neutral-200">
                <span>Conversation Memory Manager</span>
                <input
                  type="checkbox"
                  checked={memoryEnabled}
                  onChange={(e) => setMemoryEnabled(e.target.checked)}
                  className="accent-[#FFD600]"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
