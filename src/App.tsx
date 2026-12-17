import { CaptureView } from "./components/CaptureView";
import { HistoryView } from "./components/HistoryView";
import { GuideView, type GuideKind } from "./components/GuideView";
import { ReportView } from "./components/ReportView";
import { CollectView } from "./components/CollectView";
import { collectOverview, collectSubmit } from "./lib/collect";
import { manualSave } from "./lib/report";
import { toStandaloneSvg } from "./components/Topology";
import { historySave, reportEntry, worstLight, type HistoryEntry } from "./lib/history";
import { OPEN_CAPTURE_EVENT } from "./lib/capture";
import { useEffect, useRef, useState } from "react";
import { AddStep } from "./components/AddStep";
import { BriefPanel } from "./components/BriefPanel";
import { NetBar } from "./components/NetBar";
import { UpdateBar } from "./components/UpdateBar";
import { AboutDialog, WordCard } from "./components/Word";
import { openTerminal } from "./lib/term";
import { SetupWizard, markSetupDone, saveLevel, savedLevel, setupDone } from "./components/SetupWizard";
import { PlanCards, RiskBadge } from "./components/PlanCards";
import { SettingsDialog } from "./components/SettingsDialog";
import {
  briefRun,
  cancelRun,
  getAppInfo,
  getEnvironmentStatus,
  getRecipes,
  getSettings,
  voiceTyping,
  onHandoff,
  bridgeReport,
  type Handoff,
  getToolStatus,
  getTools,
  installTools,
  wslSetupStatus,
  listInterfaces,
  planMixed,
  runMixed,
  suggest,
} from "./lib/backend";
import { hasRun, peekRun, restoreRun, useRun } from "./lib/runs";
import { handoffInputs, ranOnHandoff } from "./lib/handoff";
import { addReceived, loadReceived, receivedAt, saveReceived, type Received } from "./lib/inbox";
import { USER_LEVELS, levelRank } from "./lib/types";
import type {
  AppInfo,
  Base,
  Briefing,
  EnvironmentStatus,
  Recipe,
  SettingsView,
  ToolSchema,
  UiMode,
  UserLevel,
  ValidatedPlan,
} from "./lib/types";

// 화면 배치는 docs/DEV_PLAN_v0.1.md 3장을 따른다.
// 핵심 루프: 상황 입력(또는 레시피) → 검증된 제안 카드 → 실행 → 실시간 출력 → AI 브리핑·판정

interface AiPlan {
  planId: number;
  plan: ValidatedPlan;
}

/** 한 계획에 직접 추가할 수 있는 명령 수 (백엔드 MAX_EXTRAS와 같다) */
const MAX_EXTRAS = 10;

interface BriefState {
  runId: number;
  loading: boolean;
  data?: Briefing;
  error?: string;
}

export default function App() {
  const [level, setLevelState] = useState<UserLevel>(() => savedLevel() ?? "middle");
  const setLevel = (l: UserLevel) => {
    setLevelState(l);
    saveLevel(l);
  };
  // 초기 설정 마법사: 첫 실행 때 한 번, 그 뒤로는 환경 배지를 눌렀을 때
  const [wizardOpen, setWizardOpen] = useState(() => !setupDone());
  // 다시 시작한 뒤 이어 가는 WSL 설치가 있으면 초기 설정 창을 진단 방식 단계로 연다.
  const [wizardStep, setWizardStep] = useState(0);
  useEffect(() => {
    wslSetupStatus()
      .then((w) => {
        if (w.active && w.stage !== "none") {
          setWizardStep(1);
          setWizardOpen(true);
        }
      })
      .catch(() => undefined);
  }, []);
  const [mode, setMode] = useState<UiMode>("easy");
  const [situation, setSituation] = useState("");
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [env, setEnv] = useState<EnvironmentStatus | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [tools, setTools] = useState<ToolSchema[]>([]);
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  // 가운데 화면에 띄운 것: AI 제안 또는 레시피
  const [ai, setAi] = useState<AiPlan | null>(null);
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState<ValidatedPlan | null>(null);
  const [tool, setTool] = useState<ToolSchema | null>(null);
  // 직접 추가한 명령과 "직접 명령" 화면
  const [extras, setExtras] = useState<string[]>([]);
  const [manualMode, setManualMode] = useState(false);
  const situationRef = useRef<HTMLInputElement>(null);
  // 캡처 분석 화면: null이면 닫힘, 글자는 먼저 열 파일 이름(빈 글자면 가장 최근 것)
  const [capture, setCapture] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [guide, setGuide] = useState<GuideKind | null>(null);
  // 거점 관제를 본문 자리에 보이는가. 관제 PC로 쓰는 PC에서는 켤 때부터 이것이 첫 화면이다.
  const [collectOpen, setCollectOpen] = useState(false);
  useEffect(() => {
    collectOverview()
      .then((o) => {
        if (o.config.receive) setCollectOpen(true);
      })
      .catch(() => undefined);
  }, []);
  const [collectTab, setCollectTab] = useState<"dashboard" | "send">("dashboard");
  // 메뉴별로 마지막에 보던 화면(입력, 계획, 실행 번호)
  const kept = useRef<Record<string, { inputs: Record<string, string>; plan: ValidatedPlan | null; planRunId: number | null; extras: string[]; custom: Record<string, boolean> }>>({});
  // 기록으로 이미 남긴 실행 번호
  const recorded = useRef<Set<number>>(new Set());
  // 다른 프로그램이 넘긴 진단 대상: 입력칸에 채우고 알림을 보인다. 실행하지 않는다.
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  // 진단을 고르거나 시작하면(레시피, 제안, 도구, 직접 명령, 넘겨받은 의뢰) 진단 화면으로 바꾼다.
  useEffect(() => {
    if (recipe || ai || plan || tool || manualMode || handoff) setCollectOpen(false);
  }, [recipe, ai, plan, tool, manualMode, handoff]);
  // 넘겨받은 대상을 지금 열린 진단의 입력칸에도 채웠는지
  const [handoffFilled, setHandoffFilled] = useState(false);
  // 알림을 받는 쪽이 볼 지금 상태(열린 진단, 실행 중인지)
  const live = useRef<{ recipe: Recipe | null; running: boolean }>({ recipe: null, running: false });
  // 받은 의뢰 목록(최근 20건). 띠를 닫아도 여기서 다시 찾는다.
  const [inbox, setInbox] = useState<Received[]>(loadReceived);
  const [inboxOpen, setInboxOpen] = useState(false);
  // 방금 온 의뢰: 몇 초 동안 띠를 깜박인다.
  const [handoffFresh, setHandoffFresh] = useState(false);
  useEffect(() => saveReceived(inbox), [inbox]);
  useEffect(() => {
    if (!handoffFresh) return;
    const timer = setTimeout(() => setHandoffFresh(false), 6000);
    return () => clearTimeout(timer);
  }, [handoffFresh, handoff]);

  // 마지막으로 보인 의뢰. 띠를 닫은 뒤에도 그 대상의 진단 결과는 보낸 쪽에 돌려준다.
  const lastHandoff = useRef<Handoff | null>(null);

  /** 넘겨받은 대상을 띠에 보이고 입력칸에 채운다. 실행하지 않는다. */
  function showHandoff(h: Handoff) {
    lastHandoff.current = h;
    setHandoff(h);
    setSituation(h.target);
    // 열려 있는 진단에 대상을 받는 칸이 있으면 거기에도 채운다. 실행 중이면 건드리지 않는다.
    const { recipe: open, running } = live.current;
    const filled = open && !running ? handoffInputs(open.id, h.target) : {};
    setHandoffFilled(Object.keys(filled).length > 0);
    if (Object.keys(filled).length > 0) {
      setInputs((prev) => ({ ...prev, ...filled }));
      setPlan(null);
      setPlanRunId(null);
    }
  }

  useEffect(() => {
    let stop = () => {};
    let gone = false;
    void onHandoff((h) => {
      showHandoff(h);
      setHandoffFresh(true);
      setInbox((list) => addReceived(list, h, Date.now()));
    }).then((s) => (gone ? s() : (stop = s)));
    return () => {
      gone = true;
      stop();
    };
  }, []);
  useEffect(() => {
    const open = (e: Event) => setCapture(String((e as CustomEvent).detail ?? ""));
    window.addEventListener(OPEN_CAPTURE_EVENT, open);
    return () => window.removeEventListener(OPEN_CAPTURE_EVENT, open);
  }, []);
  // 추천 목록 대신 직접 입력을 고른 입력칸
  const [custom, setCustom] = useState<Record<string, boolean>>({});
  // Expert 옵션 패널에서 누른 옵션을 명령 입력칸에 붙인다.
  const [appendReq, setAppendReq] = useState({ text: "", n: 0 });
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);

  // 실행
  const [rawOpen, setRawOpen] = useState(false);
  const [runId, setRunId] = useState<number | null>(null);
  const [runTitle, setRunTitle] = useState("");
  const [planRunId, setPlanRunId] = useState<number | null>(null);
  const [brief, setBrief] = useState<BriefState | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [interfaces, setInterfaces] = useState<string[]>([]);
  const [installRunId, setInstallRunId] = useState<number | null>(null);
  const run = useRun(runId);
  const planRun = useRun(planRunId);
  const installing = useRun(installRunId)?.active ?? false;
  live.current = { recipe, running: planRun?.active ?? false };
  const rawRef = useRef<HTMLPreElement>(null);
  const rawCount = run?.lines.length ?? 0;

  const aiOn = settings !== null && settings.provider !== "none";

  const refreshTools = () =>
    getToolStatus()
      .then((list) => setMissing(list.filter((t) => !t.installed).map((t) => t.tool)))
      .catch(() => setMissing([]));

  useEffect(() => {
    getAppInfo().then(setInfo).catch(() => setInfo(null));
    getEnvironmentStatus().then(setEnv).catch(() => setEnv(null));
    getRecipes().then(setRecipes).catch(() => setRecipes([]));
    getTools().then(setTools).catch(() => setTools([]));
    getSettings().then(setSettings).catch(() => setSettings(null));
    listInterfaces().then(setInterfaces).catch(() => setInterfaces([]));
    refreshTools();
  }, []);

  // 도구 설치가 끝나면 설치 상태를 다시 확인한다.
  useEffect(() => {
    if (installRunId !== null && !installing) refreshTools();
  }, [installRunId, installing]);

  // 새 출력이 오면 원본 출력 창을 맨 아래로 내린다.
  useEffect(() => {
    if (rawRef.current) rawRef.current.scrollTop = rawRef.current.scrollHeight;
  }, [rawCount, rawOpen]);

  // 등급이 바뀌면 허용 범위가 달라지므로 제안과 계획을 다시 받게 한다.
  useEffect(() => {
    setPlan(null);
    setAi(null);
    setExtras([]);
    setPlanRunId(null);
    setError(null);
    if (level === "general") {
      setMode("easy");
      setManualMode(false);
    }
  }, [level]);

  // Easy와 Expert는 계획을 따로 쓴다. 모드를 바꾸면 직접 추가한 명령과 계획을 비운다.
  useEffect(() => {
    setPlan(null);
    setExtras([]);
    setPlanRunId(null);
    setError(null);
  }, [mode]);

  // 실행이 끝나면 AI에게 요약과 판정을 받는다.
  const planRunDone = planRun !== null && !planRun.active && Object.keys(planRun.steps).length > 0;

  // 직접 명령으로 실행한 것이 끝나면 명령·종료 상태·출력 앞부분을 남긴다(보고서의 "직접 명령" 구역).
  useEffect(() => {
    if (!planRunDone || planRunId === null || planRunId < 0 || recipe || ai || !(manualMode || mode === "expert") || !plan || recorded.current.has(planRunId)) return;
    const done = peekRun(planRunId);
    if (!done) return;
    recorded.current.add(planRunId);
    void manualSave({ plan, run: { steps: done.steps, lines: done.lines } }).catch(() => {});
  }, [planRunDone, planRunId, recipe, ai, manualMode, mode, plan]);

  // 끝난 진단을 최근 진단 기록에 남긴다(레시피로 실행한 것만, 기록에서 다시 연 것은 빼고).
  useEffect(() => {
    if (!planRunDone || planRunId === null || planRunId < 0 || !recipe || !plan || recorded.current.has(planRunId)) return;
    const done = peekRun(planRunId);
    if (!done) return;
    recorded.current.add(planRunId);
    const target = plan.target ?? Object.values(inputs).find((v) => v) ?? "";
    // 구성도는 내보낸 보고서에 넣을 수 있게 그림으로도 남긴다.
    const topo_svg: Record<string, string> = {};
    for (const [order, result] of Object.entries(done.results)) {
      if (result.topology) topo_svg[order] = toStandaloneSvg(result.topology);
    }
    const entry = {
      meta: { title: recipe.title, recipe: recipe.id, target, light: worstLight(done), steps: plan.steps.length },
      recipe_id: recipe.id,
      inputs,
      extras,
      plan,
      run: done,
      topo_svg,
    };
    void historySave(entry).catch(() => {});
    // 관제 PC: 보내기나 받기를 켠 PC에서만 백엔드가 받아 넣는다(기본은 둘 다 꺼짐 — 아무것도 나가지 않는다).
    void collectSubmit(reportEntry(entry)).catch(() => {});
    // 다른 프로그램이 넘긴 대상을 진단한 것이면 결과를 보낸 쪽에 돌려준다(대상을 고쳐 실행한 것은 보내지 않는다).
    const asked = lastHandoff.current;
    if (asked?.request_id && ranOnHandoff(recipe.id, inputs, asked.target)) {
      const who = asked.from === "storyfirewall" ? "스토리방화벽" : asked.from;
      void bridgeReport(asked.request_id, reportEntry(entry))
        .then((sent) => {
          if (!sent) return;
          setNotice(
            sent.live
              ? `진단 결과를 ${who}에 보냈습니다 (${asked.target}, 단계별 결과 포함).`
              : `${who}의 접속이 끊겨 진단 결과를 보관했습니다. ${who}이(가) 다시 물으면 전달합니다 (${asked.target}).`,
          );
        })
        .catch(() => {});
    }
  }, [planRunDone, planRunId]);
  useEffect(() => {
    if (!planRunDone || planRunId === null || !aiOn || brief?.runId === planRunId) return;
    const id = planRunId;
    setBrief({ runId: id, loading: true });
    briefRun(id, level)
      .then((data) => setBrief({ runId: id, loading: false, data }))
      .catch((e) => setBrief({ runId: id, loading: false, error: String(e) }));
  }, [planRunDone, planRunId, aiOn, brief?.runId, level]);

  const levelInfo = USER_LEVELS.find((l) => l.id === level)!;
  const showCommands = level !== "general";
  const allowed = (min: UserLevel) => levelRank(level) >= levelRank(min);
  const expert = mode === "expert";
  const shownPlan = expert ? plan : (plan ?? ai?.plan ?? null);
  const base: Base | null = expert
    ? { kind: "none" }
    : ai
    ? { kind: "ai", plan_id: ai.planId }
    : recipe
      ? { kind: "recipe", id: recipe.id, inputs }
      : manualMode
        ? { kind: "none" }
        : null;
  const shownBrief = brief && brief.runId === planRunId ? brief : null;

  /** 지금 보던 진단의 입력, 계획, 결과를 기억해 둔다. 다른 메뉴에 갔다 오면 그대로 다시 보인다. */
  function leaveRecipe() {
    if (recipe) kept.current[recipe.id] = { inputs, plan, planRunId, extras, custom };
  }

  function pickRecipe(r: Recipe, prefilled: Record<string, string> = {}) {
    setCollectOpen(false);
    leaveRecipe();
    setAi(null);
    setManualMode(false);
    setRecipe(r);
    setError(null);
    setNotice(null);
    // 다른 메뉴에 갔다가 돌아온 것이면 보던 화면을 되살린다. 같은 메뉴를 다시 누르면 새로 시작한다.
    const back = Object.keys(prefilled).length === 0 && recipe?.id !== r.id ? kept.current[r.id] : undefined;
    if (back) {
      setInputs(back.inputs);
      setExtras(back.extras);
      setCustom(back.custom);
      setPlan(back.plan);
      setPlanRunId(back.planRunId !== null && hasRun(back.planRunId) ? back.planRunId : null);
      return;
    }
    setExtras([]);
    setCustom({});
    // 기본값이 있는 입력은 미리 채워 둔다.
    const defaults = Object.fromEntries(r.inputs.filter((i) => i.default).map((i) => [i.name, i.default as string]));
    setInputs({ ...defaults, ...prefilled });
    setPlan(null);
    setPlanRunId(null);
  }

  /** 기록에서 고른 진단을 그때의 계획과 결과로 다시 연다. */
  function openHistory(entry: HistoryEntry, time: number) {
    const r = recipes.find((x) => x.id === entry.recipe_id);
    setHistoryOpen(false);
    if (!r) {
      setError("이 기록의 진단 종류를 지금 판에서 찾지 못했습니다.");
      return;
    }
    leaveRecipe();
    setAi(null);
    setManualMode(false);
    setRecipe(r);
    setInputs(entry.inputs);
    setExtras(entry.extras);
    setCustom({});
    setPlan(entry.plan);
    setPlanRunId(restoreRun(entry.run));
    setError(null);
    const d = new Date(time);
    setNotice(
      entry.meta.imported
        ? `다른 PC에서 가져온 기록입니다 (가져온 시각 ${d.toLocaleString("ko-KR")}). 이 PC에서 실행한 결과가 아닙니다. 다시 실행하면 이 PC에서 새로 진단합니다.`
        : `기록에서 연 결과입니다 (${d.toLocaleString("ko-KR")}). 지금 상태를 보려면 다시 실행하세요.`,
    );
  }

  async function makePlan(r: Recipe | null = recipe, values: Record<string, string> = inputs, added: string[] = extras) {
    if (!r) return;
    setError(null);
    setPlanRunId(null);
    try {
      setPlan(await planMixed({ kind: "recipe", id: r.id, inputs: values }, added, level));
    } catch (e) {
      setPlan(null);
      setError(String(e));
    }
  }

  // 직접 추가한 명령이 바뀌면 계획을 다시 검증해 보여 준다.
  async function changeExtras(next: string[]) {
    if (!base) return;
    setError(null);
    setPlanRunId(null);
    try {
      if (base.kind === "none" && next.length === 0) setPlan(null);
      else setPlan(await planMixed(base, next, level));
      setExtras(next);
    } catch (e) {
      setError(String(e));
    }
  }

  function openManual() {
    setAi(null);
    leaveRecipe();
    setRecipe(null);
    setPlan(null);
    setExtras([]);
    setPlanRunId(null);
    setError(null);
    setNotice(null);
    setManualMode(true);
  }

  // 직접 추가한 단계를 뺀다. 직접 추가한 단계는 계획 맨 뒤에 차례로 붙어 있다.
  function removeStep(order: number) {
    if (!shownPlan) return;
    const firstManual = shownPlan.steps.length - extras.length + 1;
    changeExtras(extras.filter((_, i) => i !== order - firstManual));
  }

  // 옴니박스: 상황을 보내 제안을 받는다.
  async function ask() {
    if (suggesting || situation.trim() === "") return;
    setSuggesting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await suggest(situation, level);
      setMode("easy");
      if (res.kind === "plan") {
        leaveRecipe();
    setRecipe(null);
        setManualMode(false);
        setExtras([]);
        setPlan(null);
        setPlanRunId(null);
        setAi({ planId: res.plan_id, plan: res.plan });
        setNotice(res.note);
      } else if (res.kind === "recipe") {
        const r = recipes.find((x) => x.id === res.recipe_id);
        if (r && allowed(r.min_level)) {
          pickRecipe(r, res.inputs);
          setNotice(res.note);
          if (r.inputs.every((i) => res.inputs[i.name] || i.optional || i.default)) await makePlan(r, res.inputs);
        } else {
          setNotice("맞는 레시피가 있지만 현재 등급에서는 쓸 수 없습니다.");
        }
      } else {
        setNotice(res.text);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setSuggesting(false);
    }
  }

  async function execute(onlyStep: number | null, confirmed: boolean) {
    setError(null);
    try {
      if (!base) return;
      const started = await runMixed(base, extras, level, confirmed, onlyStep);
      const title = ai ? ai.plan.summary || "AI 제안" : recipe ? recipe.title : "직접 명령";
      setRunId(started.run_id);
      setPlanRunId(started.run_id);
      setRunTitle(title);
    } catch (e) {
      setError(String(e));
    }
  }

  async function install() {
    setError(null);
    try {
      const started = await installTools();
      setRunId(started.run_id);
      setInstallRunId(started.run_id);
      setRunTitle("도구 설치");
      setRawOpen(true);
    } catch (e) {
      setError(String(e));
    }
  }

  // WSL이 없어도 기본 진단으로 실행한다. 기본 진단으로 못 하는 단계는 계획에서 따로 막혀 나온다.
  const disabledReason = env === null ? "환경을 확인하는 중입니다." : installing ? "도구를 설치하는 중입니다." : null;

  const cards = shownPlan && (
    <>
      {shownBrief && <BriefPanel brief={shownBrief} />}
      <PlanCards
        plan={shownPlan}
        level={level}
        run={planRun}
        disabledReason={disabledReason}
        onRun={execute}
        onCancel={() => planRunId !== null && cancelRun(planRunId)}
        onRemove={removeStep}
      />
    </>
  );
  const addStep = base && (shownPlan || manualMode) && (
    <AddStep tools={tools} level={level} count={extras.length} max={MAX_EXTRAS} onAdd={(text) => changeExtras([...extras, text])} />
  );

  return (
    <div className="flex h-full flex-col">
      {/* 상단 헤더 */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-5 py-3">
        <div className="flex shrink-0 items-baseline gap-2">
          <span className="text-lg font-bold tracking-tight text-accent">NetX</span>
          <span className="text-xs text-dim" title={info?.channel ? `${info.channel} 채널 · 새 버전이 올라오면 서명을 확인한 뒤 자동으로 업데이트됩니다` : undefined}>
            v{info?.version ?? "…"}
            {info?.commit ? ` · ${info.commit}` : ""}
          </span>
          <button type="button" onClick={() => setAboutOpen(true)} className="text-xs text-dim underline decoration-dotted hover:text-ink">
            정보
          </button>
          <button
            type="button"
            onClick={() => openTerminal().catch((e) => setError(String(e)))}
            title="넷엑스 터미널: 시리얼, SSH, Telnet, FTP, TFTP 접속 (별도 창)"
            className="ml-1 rounded border border-line px-2 py-0.5 text-xs text-dim hover:border-accent hover:text-accent"
          >
            터미널
          </button>
        </div>

        <form
          className="flex min-w-[18rem] flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            ask();
          }}
        >
          <input
            ref={situationRef}
            value={situation}
            onChange={(e) => setSituation(e.target.value)}
            placeholder="상황을 입력하세요. 예: 회사 홈페이지가 가끔 느려요"
            className="w-full min-w-0 rounded-l-md border border-line bg-raised px-4 py-2 text-sm outline-none placeholder:text-dim focus:border-accent"
          />
          {settings?.voice_input && (
            <button
              type="button"
              onClick={() => {
                // 입력칸에 초점을 둔 뒤 Windows 음성 입력을 연다. 말한 것은 Windows가 입력칸에 넣는다.
                situationRef.current?.focus();
                setTimeout(() => voiceTyping().catch((e) => setError(String(e))), 120);
              }}
              title="Windows 음성 입력을 엽니다 (Windows 키 + H). 소리는 Windows가 Microsoft 음성 서비스로 보내 글자로 바꿉니다."
              aria-label="음성 입력"
              className="shrink-0 border-y border-line bg-raised px-3 text-base hover:bg-line"
            >
              🎤
            </button>
          )}
          <button
            type="submit"
            disabled={suggesting || situation.trim() === ""}
            title={aiOn ? "AI가 도구와 옵션을 제안합니다" : "AI가 연결되지 않아 키워드로 레시피를 찾습니다"}
            className="shrink-0 rounded-r-md bg-accent px-4 text-sm font-semibold whitespace-nowrap text-void disabled:bg-raised disabled:font-normal disabled:text-dim"
          >
            {suggesting ? "찾는 중…" : "제안 받기"}
          </button>
        </form>

        <label className="flex shrink-0 items-center gap-2 text-sm whitespace-nowrap">
          <span className="text-dim">등급</span>
          <select
            value={level}
            onChange={(e) => setLevel(e.target.value as UserLevel)}
            className="rounded-md border border-line bg-raised px-2 py-1.5 text-sm outline-none focus:border-accent"
          >
            {USER_LEVELS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>

        <div className="flex shrink-0 overflow-hidden rounded-md border border-line text-sm">
          {(["easy", "expert"] as UiMode[]).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              disabled={m === "expert" && level === "general"}
              className={`px-3 py-1.5 ${mode === m ? "bg-accent font-semibold text-void" : "bg-raised text-dim"} disabled:opacity-40`}
            >
              {m === "easy" ? "Easy" : "Expert"}
            </button>
          ))}
        </div>

        <button
          onClick={() => setSettingsOpen(true)}
          title="설정 (AI 연결, 구성도용 SNMP, 음성 입력, 자동 업데이트, 말씀 언어)"
          className="flex shrink-0 items-center gap-2 rounded-full border border-line px-3 py-1 text-xs whitespace-nowrap hover:border-accent"
        >
          <span className="font-semibold text-ink">⚙ 설정</span>
          <span className={`flex items-center gap-1.5 border-l border-line pl-2 ${aiOn ? "text-safe" : "text-dim"}`}>
            <span className={`h-2 w-2 rounded-full ${aiOn ? "bg-safe" : "bg-dim"}`} />
            {aiOn ? (settings?.provider === "ollama" ? "AI 로컬" : "AI 온라인") : "AI 꺼짐"}
          </span>
        </button>

        {inbox.length > 0 && (
          <div className="relative shrink-0">
            <button
              onClick={() => setInboxOpen((v) => !v)}
              title="다른 프로그램이 넘긴 진단 대상 (최근 20건)"
              className={`rounded-full border px-3 py-1 text-xs whitespace-nowrap ${
                inbox.some((r) => !r.read) ? "border-accent bg-accent font-bold text-void" : "border-line text-dim"
              }`}
            >
              받은 의뢰 {inbox.filter((r) => !r.read).length || inbox.length}
            </button>
            {inboxOpen && (
              <div className="absolute right-0 z-50 mt-2 w-96 rounded-md border border-line bg-panel p-2 text-xs shadow-lg">
                <p className="px-2 pb-1 text-dim">고르면 입력칸에 다시 채웁니다. 자동으로 실행하지 않습니다.</p>
                <ul className="max-h-80 overflow-y-auto">
                  {inbox.map((r) => (
                    <li key={`${r.at}-${r.target}`}>
                      <button
                        onClick={() => {
                          showHandoff(r);
                          setInbox((list) => list.map((x) => (x.at === r.at && x.target === r.target ? { ...x, read: true } : x)));
                          setInboxOpen(false);
                        }}
                        className="flex w-full items-baseline gap-2 rounded px-2 py-1.5 text-left hover:bg-raised"
                      >
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${r.read ? "bg-transparent" : "bg-accent"}`} />
                        <span className="shrink-0 text-dim">{receivedAt(r.at)}</span>
                        <span className="min-w-0 flex-1 truncate">
                          <span className="font-mono text-ink">{r.target}</span>
                          {r.name && <span className="text-dim"> — {r.name}</span>}
                        </span>
                        <span className="shrink-0 text-dim">{r.from === "storyfirewall" ? "스토리방화벽" : r.from}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <button
                  onClick={() => {
                    setInbox([]);
                    setInboxOpen(false);
                  }}
                  className="mt-1 w-full rounded border border-line px-2 py-1 text-dim hover:bg-raised"
                >
                  목록 비우기
                </button>
              </div>
            )}
          </div>
        )}

        <EnvBadge env={env} onClick={() => setWizardOpen(true)} />
      </header>

      <UpdateBar />
      {handoff && (
        <div
          role="status"
          className={`relative z-50 flex items-center gap-3 border-b-2 border-accent bg-accent/25 px-5 py-2.5 text-sm ${handoffFresh ? "animate-pulse" : ""}`}
        >
          <span className="shrink-0 rounded bg-accent px-2 py-0.5 text-xs font-bold text-void">조회 의뢰</span>
          <span className="min-w-0 flex-1">
            <span className="font-semibold">{handoff.from === "storyfirewall" ? "스토리방화벽" : handoff.from}</span>에서 진단 대상을 넘겨받았습니다:{" "}
            <span className="font-mono text-accent">{handoff.target}</span>
            {handoff.name && (
              <span className="text-dim">
                {" "}
                — <span className="font-mono">{handoff.name}</span>(으)로 접속한 것으로 기록된 주소
              </span>
            )}
            {handoff.note && <span className="text-dim"> ({handoff.note})</span>}
            <span className="block text-xs text-dim">
              {handoffFilled
                ? "지금 열린 진단의 입력칸에 채워 두었습니다. [계획 보기]를 누르세요. 자동으로 실행하지 않습니다."
                : recipe && Object.keys(handoffInputs(recipe.id, handoff.target)).length === 0
                  ? "서브넷 스캔, 구성도, 포트 추적, 대역폭은 넘겨받은 대상을 넣을 칸이 없어 그대로 둡니다. 왼쪽에서 라우팅 지연 분석, 웹 장애 진단, 패킷 캡처를 고르면 채워집니다. 자동으로 실행하지 않습니다."
                  : "입력칸에 채워 두었습니다. [제안 받기]를 누르거나 왼쪽에서 진단을 고르세요. 자동으로 실행하지 않습니다."}
            </span>
          </span>
          <button
            onClick={() => {
              setHandoff(null);
              setInbox((list) => list.map((r) => (r.target === handoff.target ? { ...r, read: true } : r)));
            }}
            className="shrink-0 rounded border border-accent px-3 py-1 text-xs font-semibold hover:bg-accent hover:text-void"
          >
            닫기
          </button>
        </div>
      )}
      <NetBar
        onCollect={(tab) => {
          setCollectTab(tab);
          setCollectOpen(true);
        }}
      />

      <div className="flex min-h-0 flex-1">
        {/* 좌측 패널 */}
        <aside className="w-60 shrink-0 overflow-y-auto border-r border-line bg-panel p-3">
          <button
            onClick={() => {
              setCollectTab("dashboard");
              setCollectOpen(true);
            }}
            aria-current={collectOpen ? "page" : undefined}
            title="다른 PC의 NetX가 진단한 결과를 이 PC에 모으거나, 이 PC의 결과를 관제 PC로 보냅니다. 둘 다 기본은 꺼져 있습니다."
            className={`mb-3 flex w-full items-center gap-2 rounded-md border px-2 py-2 text-left text-sm font-semibold ${collectOpen ? "border-accent/60 bg-raised text-accent" : "border-line hover:bg-raised"}`}
          >
            <span className="text-base">📡</span>
            <span className="flex-1">거점 관제</span>
          </button>
          {mode === "easy" ? (
            <>
              <h2 className="mb-2 px-1 text-xs font-semibold text-dim">상황 레시피</h2>
              <ul className="space-y-1">
                {recipes.map((r) => {
                  const ok = allowed(r.min_level);
                  return (
                    <li key={r.id}>
                      <button
                        onClick={() => {
                          const filled = handoff ? handoffInputs(r.id, handoff.target) : {};
                          setHandoffFilled(Object.keys(filled).length > 0);
                          pickRecipe(r, filled);
                        }}
                        disabled={!ok}
                        title={ok ? r.description : "현재 등급에서는 쓸 수 없습니다"}
                        className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-raised disabled:opacity-40 disabled:hover:bg-transparent ${
                          !ai && recipe?.id === r.id ? "bg-raised" : ""
                        }`}
                      >
                        <span className="text-base">{r.icon}</span>
                        <span className="flex-1">{r.title}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <h2 className="mt-4 mb-2 px-1 text-xs font-semibold text-dim">직접 하기</h2>
              <button
                onClick={() => setHistoryOpen(true)}
                title="끝난 진단의 결과를 다시 봅니다. 최근 30건까지 이 PC에만 남습니다."
                className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-raised"
              >
                <span className="text-base">🕘</span>
                <span className="flex-1">최근 진단</span>
              </button>
              <button
                onClick={() => setReportOpen(true)}
                title="구역과 기간을 골라 보고서 파일 하나를 만듭니다. 고른 자리에 파일로만 저장하고 어디로도 보내지 않습니다."
                className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-raised"
              >
                <span className="text-base">📄</span>
                <span className="flex-1">보고서 만들기</span>
              </button>
              <button
                onClick={() => setCapture("")}
                title="저장해 둔 패킷 캡처를 열어 요약, 문제 찾기, 패킷 목록을 봅니다."
                className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-raised"
              >
                <span className="text-base">📂</span>
                <span className="flex-1">캡처 분석</span>
              </button>
              {level !== "general" && (
                <>
                  <button
                    onClick={openManual}
                    title="도구와 옵션을 직접 정해서 실행합니다. 실행 전에 검증으로 위험도와 예상을 볼 수 있습니다."
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-raised ${
                      manualMode && !ai && !recipe ? "bg-raised" : ""
                    }`}
                  >
                    <span className="text-base">⌨️</span>
                    <span className="flex-1">직접 명령</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <h2 className="mb-2 px-1 text-xs font-semibold text-dim">도구</h2>
              <ul className="space-y-1">
                {tools.map((t) => (
                  <li key={t.tool}>
                    <button
                      onClick={() => setTool(t)}
                      disabled={!allowed(t.min_level)}
                      title={t.description}
                      className={`w-full rounded-md px-2 py-2 text-left text-sm hover:bg-raised disabled:opacity-40 ${
                        tool?.tool === t.tool ? "bg-raised" : ""
                      }`}
                    >
                      <span className="font-mono">{t.tool}</span>
                      <span className="ml-2 text-xs text-dim">{t.options.length}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h2 className="mt-4 mb-2 px-1 text-xs font-semibold text-dim">안내</h2>
          <button
            onClick={() => setGuide("intro")}
            title="넷엑스의 특징과 장점, 쓰는 곳을 소개하는 영상(약 2분, 자막 포함)"
            className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-raised"
          >
            <span className="text-base">🎬</span>
            <span className="flex-1">소개 영상</span>
          </button>
          <button
            onClick={() => setGuide("usage")}
            title="처음 켜기부터 거점 관제까지 차례대로 보여 주는 사용법 영상(약 5분, 자막과 차례 포함)"
            className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-raised"
          >
            <span className="text-base">🎓</span>
            <span className="flex-1">사용법 영상</span>
          </button>
        </aside>

        {/* 중앙: 거점 관제(본문 자리) 또는 제안 카드 영역 */}
        {collectOpen && (
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-void">
            <CollectView key={collectTab} initial={collectTab} />
          </main>
        )}
        <main className={`min-w-0 flex-1 overflow-y-auto p-6 ${collectOpen ? "hidden" : ""}`}>
          {error && (
            <p className="mx-auto mb-5 max-w-3xl rounded-md border border-danger/40 px-3 py-2 text-sm text-danger">{error}</p>
          )}
          {notice && (
            <p className="mx-auto mb-5 max-w-3xl rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-sm">{notice}</p>
          )}
          {missing.length > 0 && (
            <div className="mx-auto mb-5 flex max-w-3xl items-center gap-4 rounded-md border border-caution/50 bg-caution/10 px-4 py-3 text-sm">
              <p className="flex-1">
                <span className="font-semibold text-caution">WSL에 설치되지 않은 도구가 있습니다.</span>
                <span className="ml-2 font-mono text-xs text-dim">{missing.join(", ")}</span>
              </p>
              <button
                onClick={install}
                disabled={installing}
                title="WSL(Ubuntu)에서 apt로 진단 도구를 설치합니다. root 권한으로 실행됩니다."
                className="shrink-0 rounded-md bg-caution px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-void disabled:opacity-50"
              >
                {installing ? "설치 중…" : "도구 설치"}
              </button>
            </div>
          )}

          {expert ? (
            <div className="mx-auto max-w-3xl">
              <h1 className="text-xl font-semibold">{tool ? tool.title : "명령 조립"}</h1>
              <p className="mt-1 text-sm text-dim">
                {tool
                  ? `${tool.description} 오른쪽 옵션을 누르면 명령에 붙습니다. [검증]으로 확인한 뒤 [계획에 추가]하고 실행하세요.`
                  : "왼쪽에서 도구를 고르면 사용 형식이 나오고, 오른쪽 옵션을 눌러 명령을 조립할 수 있습니다."}
              </p>
              {cards}
              <AddStep
                key={tool?.tool ?? "none"}
                tools={tools}
                level={level}
                count={extras.length}
                max={MAX_EXTRAS}
                onAdd={(text) => changeExtras([...extras, text])}
                initialTool={tool?.tool}
                defaultOpen
                appendReq={appendReq}
                hideOptions
              />
            </div>
          ) : mode === "easy" && ai ? (
            <div className="mx-auto max-w-3xl">
              <p className="text-xs font-semibold text-accent">AI 제안</p>
              <h1 className="mt-1 text-xl font-semibold">{ai.plan.summary || "진단 계획"}</h1>
              {ai.plan.target && (
                <p className="mt-1 text-sm text-dim">
                  대상 <span className="font-mono text-ink">{ai.plan.target}</span>
                </p>
              )}
              <p className="mt-2 text-xs text-dim">AI가 만든 계획입니다. 명령과 이유를 확인한 뒤 실행하세요.</p>
              {cards}
              {addStep}
            </div>
          ) : mode === "easy" && manualMode ? (
            <div className="mx-auto max-w-3xl">
              <h1 className="text-xl font-semibold">⌨️ 직접 명령</h1>
              <p className="mt-1 text-sm text-dim">
                도구와 옵션을 직접 정해서 실행합니다. 등록된 도구와 허용된 옵션만 쓸 수 있고, 모든 명령은 실행 전에 검증을 거칩니다.
              </p>
              {cards}
              {addStep}
            </div>
          ) : mode === "easy" && recipe ? (
            <div className="mx-auto max-w-3xl">
              <h1 className="text-xl font-semibold">
                {recipe.icon} {recipe.title}
              </h1>
              <p className="mt-1 text-sm text-dim">{recipe.description}</p>

              <form
                className="mt-5 flex flex-wrap items-start gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  makePlan();
                }}
              >
                {recipe.inputs.map((input) => {
                  const change = (value: string) => {
                    setInputs({ ...inputs, [input.name]: value });
                    setPlan(null);
                    setPlanRunId(null);
                  };
                  const field =
                    "rounded-md border border-line bg-raised px-3 py-2 font-mono text-sm text-ink outline-none placeholder:text-dim/60 focus:border-accent";
                  // 고를 수 있는 값이 정해진 입력은 목록으로 보여 준다.
                  const choices =
                    input.values.length > 0
                      ? input.values.map((v, i) => ({ value: v, label: input.value_labels[i] ?? v }))
                      : input.source === "interfaces" && interfaces.length > 0
                        ? interfaces.map((v) => ({ value: v, label: v === "any" ? "any (전체)" : v }))
                        : null;
                  const suggested = input.suggestions.length > 0;
                  const value = inputs[input.name] ?? input.default ?? "";
                  const typing = suggested && (custom[input.name] || (value !== "" && !input.suggestions.includes(value)));
                  return (
                    <label
                      key={input.name}
                      className={`flex flex-col gap-1 text-xs text-dim ${suggested ? "min-w-full" : "min-w-36 flex-1"}`}
                    >
                      <span>
                        {input.label}
                        {input.optional && <span className="ml-1 opacity-60">(선택)</span>}
                      </span>
                      {choices ? (
                        <select value={value} onChange={(e) => change(e.target.value)} className={field}>
                          {choices.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      ) : suggested ? (
                        <div className="flex gap-2">
                          <select
                            value={typing ? "" : value}
                            onChange={(e) => {
                              setCustom({ ...custom, [input.name]: e.target.value === "" });
                              change(e.target.value);
                            }}
                            className={`${field} min-w-0 flex-1`}
                          >
                            {input.suggestions.map((v, i) => (
                              <option key={v} value={v}>
                                {input.suggestion_labels[i] ? `${input.suggestion_labels[i]} · ${v}` : v}
                              </option>
                            ))}
                            <option value="">직접 입력…</option>
                          </select>
                          {typing && (
                            <input
                              value={value}
                              onChange={(e) => change(e.target.value)}
                              placeholder={input.example ?? ""}
                              spellCheck={false}
                              autoFocus
                              className={`${field} min-w-0 flex-1`}
                            />
                          )}
                        </div>
                      ) : (
                        <input
                          value={inputs[input.name] ?? ""}
                          onChange={(e) => change(e.target.value)}
                          placeholder={input.example ? `예: ${input.example}` : ""}
                          spellCheck={false}
                          className={field}
                        />
                      )}
                      {input.hint && <span className="leading-relaxed opacity-80">{input.hint}</span>}
                    </label>
                  );
                })}
                <button
                  type="submit"
                  className="mt-5 shrink-0 rounded-md bg-accent px-4 py-2 text-sm font-semibold whitespace-nowrap text-void"
                >
                  계획 보기
                </button>
              </form>
              {cards}
              {addStep}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center">
              <div className="max-w-lg text-center">
                <p className="text-2xl font-semibold">무엇이 문제인가요?</p>
                <p className="mt-3 text-sm leading-relaxed text-dim">
                  {mode === "easy"
                    ? "위 입력창에 상황을 적고 [제안 받기]를 누르거나, 왼쪽에서 상황 레시피를 고르세요. 실행할 도구와 옵션 조합이 이유·예상 결과와 함께 표시됩니다."
                    : "왼쪽에서 도구를 고르면 오른쪽에 쓸 수 있는 옵션이 표시됩니다."}
                </p>
                <p className="mt-6 text-xs text-dim">
                  현재 등급: <span className="text-ink">{levelInfo.label}</span> · {levelInfo.hint}
                </p>
                <WordCard className="mx-auto mt-10 w-fit" />
              </div>
            </div>
          )}
        </main>

        {/* 우측: 옵션 패널 (목록 보기) */}
        {showCommands && mode === "expert" && (
          <aside className="w-96 shrink-0 overflow-y-auto border-l border-line bg-panel p-4">
            {tool ? (
              <OptionList
                tool={tool}
                onPick={(o) => setAppendReq((r) => ({ text: `${o.flag}${o.type === "boolean" ? "" : " "}`, n: r.n + 1 }))}
              />
            ) : (
              <>
                <p className="text-sm text-dim">왼쪽에서 도구를 고르면 옵션이 표시됩니다.</p>
                <WordCard className="mt-8" />
              </>
            )}
          </aside>
        )}
      </div>

      {/* 하단: 명령 미리보기, 브리핑, 원본 출력 */}
      <footer className="border-t border-line bg-panel">
        {showCommands && (
          <div className="flex items-center gap-3 border-b border-line px-5 py-2 font-mono text-sm">
            <span className="text-accent">$</span>
            <span className="truncate text-dim">
              {shownPlan
                ? shownPlan.steps.map((s) => s.display).join("  ·  ")
                : "실행할 명령이 여기에 조립됩니다"}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 px-5 py-2 text-sm">
          <span className="flex min-w-0 items-center gap-3 text-dim">
            {run ? (
              <>
                <span className={`shrink-0 ${run.active ? "text-accent" : ""}`}>
                  {runTitle} · {run.active ? "실행 중…" : "실행 끝"} · 출력 {run.lines.length}줄
                </span>
                {run.active && (
                  <button onClick={() => cancelRun(run.run_id)} className="shrink-0 rounded border border-danger/50 px-2 py-0.5 text-xs text-danger">
                    ■ 중지
                  </button>
                )}
                {shownBrief?.data && <span className="truncate text-ink">{shownBrief.data.headline}</span>}
              </>
            ) : aiOn ? (
              "실행이 끝나면 AI 브리핑과 판정이 표시됩니다"
            ) : (
              "AI를 연결하면 실행 결과의 요약과 판정을 볼 수 있습니다 (우측 위 [⚙ 설정])"
            )}
          </span>
          {showCommands && (
            <button onClick={() => setRawOpen((v) => !v)} className="shrink-0 text-xs text-dim hover:text-ink">
              원본 출력 {rawOpen ? "접기 ▾" : "펼치기 ▴"}
            </button>
          )}
        </div>
        {showCommands && rawOpen && (
          <pre ref={rawRef} className="h-48 overflow-auto border-t border-line bg-void px-5 py-3 font-mono text-xs text-dim">
            {run && run.lines.length > 0
              ? run.lines.slice(-500).map((l, i) => (
                  <div key={i} className={l.stream === "stderr" ? "text-caution" : "text-ink"}>
                    <span className="text-dim">[{l.order}] </span>
                    {l.line}
                  </div>
                ))
              : "(아직 실행 기록이 없습니다)"}
          </pre>
        )}
      </footer>

      {aboutOpen && <AboutDialog info={info} onClose={() => setAboutOpen(false)} />}
      {wizardOpen && (
        <SetupWizard
          key={wizardStep}
          env={env}
          level={level}
          missing={missing}
          installing={installing}
          initialStep={wizardStep}
          aiOn={aiOn}
          onLevel={setLevel}
          onRecheck={async () => {
            setEnv(await getEnvironmentStatus().catch(() => null));
            await refreshTools();
          }}
          onInstall={install}
          onOpenSettings={() => setSettingsOpen(true)}
          onClose={() => {
            markSetupDone();
            setWizardStep(0);
            setWizardOpen(false);
          }}
        />
      )}
      {settingsOpen && settings && (
        <SettingsDialog initial={settings} onClose={() => setSettingsOpen(false)} onSaved={setSettings} />
      )}
      {historyOpen && (
        <HistoryView
          onOpen={openHistory}
          onReport={() => {
            setHistoryOpen(false);
            setReportOpen(true);
          }}
          onClose={() => setHistoryOpen(false)}
        />
      )}
      {reportOpen && <ReportView onClose={() => setReportOpen(false)} />}
      {guide && <GuideView initial={guide} onClose={() => setGuide(null)} />}
      {capture !== null && <CaptureView key={capture} initial={capture} onClose={() => setCapture(null)} />}
    </div>
  );
}

function OptionList({ tool, onPick }: { tool: ToolSchema; onPick: (o: ToolSchema["options"][number]) => void }) {
  const groups = new Map<string, ToolSchema["options"]>();
  for (const o of tool.options) {
    const key = o.risk === "forbidden" ? "금지 (실행 불가)" : (o.group ?? "기타");
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }
  return (
    <>
      <h2 className="font-semibold">{tool.title}</h2>
      <p className="mt-1 text-xs leading-relaxed text-dim">{tool.description}</p>
      {[...groups.entries()].map(([group, options]) => (
        <section key={group} className="mt-4">
          <h3 className="mb-1 text-xs font-semibold text-dim">{group}</h3>
          <ul className="space-y-1">
            {options.map((o) => (
              <li key={o.flag}>
                <button
                  onClick={() => onPick(o)}
                  disabled={o.risk === "forbidden"}
                  title={o.risk === "forbidden" ? "실행할 수 없는 옵션입니다" : "누르면 명령 끝에 붙습니다"}
                  className="flex w-full items-start gap-2 rounded px-1 py-0.5 text-left text-sm hover:bg-raised disabled:hover:bg-transparent"
                >
                  <code className="w-28 shrink-0 font-mono text-xs leading-5 break-all text-accent">
                    {o.flag}
                    {o.type !== "boolean" && o.risk !== "forbidden" && <span className="text-dim"> &lt;값&gt;</span>}
                  </code>
                  <span className={`flex-1 text-xs leading-5 ${o.risk === "forbidden" ? "text-dim line-through" : ""}`}>{o.label}</span>
                  {o.risk !== "safe" && <RiskBadge risk={o.risk} />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function EnvBadge({ env, onClick }: { env: EnvironmentStatus | null; onClick: () => void }) {
  if (!env) return <span className="shrink-0 text-xs text-dim">환경 확인 중…</span>;
  const full = env.mode === "full";
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${env.message}\n누르면 초기 설정을 다시 엽니다.`}
      className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs whitespace-nowrap ${
        full ? "border-safe/40 text-safe" : "border-caution/40 text-caution"
      }`}
    >
      <span className={`h-2 w-2 rounded-full ${full ? "bg-safe" : "bg-caution"}`} />
      {full ? "전체 진단" : "기본 진단"}
    </button>
  );
}
