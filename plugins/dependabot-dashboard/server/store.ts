import {
  type DashboardSettings,
  type Overview,
  type Snapshot,
  addCounts,
  emptyCounts,
} from "../shared/alerts";
import type { GhClient } from "./gh";
import { firstLine } from "./redact";
import { scanAlerts } from "./scan";

/** 失敗した直後は自動では取り直さない時間。ポーリングのたびに再実行しないため。 */
const RETRY_AFTER_FAILURE_MS = 5 * 60_000;
/** 取得中にアカウントや設定が変わったときに取り直す上限。無限ループ防止。 */
const MAX_ATTEMPTS = 3;

type Scan = typeof scanAlerts;

export interface StoreEvents {
  onStart?: () => void;
  onDone?: (snapshot: Snapshot, elapsedMs: number) => void;
  onError?: (message: string) => void;
}

export interface StoreDeps {
  gh: GhClient;
  readSettings: () => Promise<DashboardSettings>;
  events?: StoreEvents;
  /** テスト用の差し替え。 */
  scan?: Scan;
  now?: () => number;
}

/** 取得結果のメモリ上の置き場。取得は同時に 1 本だけ。 */
export class DashboardStore {
  private snapshotValue: Snapshot | null = null;
  /** snapshot または error を記録したときのアカウント。別アカウントの状態を見せないために使う。 */
  private knownUser: string | undefined;
  private running: Promise<void> | undefined;
  private controller: AbortController | undefined;
  private runUser = "";
  private runKey = "";
  private stale = false;
  private progress: Overview["progress"];
  private error: string | undefined;
  private lastFailureAt: number | undefined;
  private appliedKey: string | undefined;
  /** 設定かアカウントが変わり、取り直しが必要。snapshot() が先に気づいても次の overview() で取り直す。 */
  private dirty = false;
  private disposed = false;

  private readonly scan: Scan;
  private readonly now: () => number;

  constructor(private readonly deps: StoreDeps) {
    this.scan = deps.scan ?? scanAlerts;
    this.now = deps.now ?? Date.now;
  }

  /** 状態を返す。古ければ裏で取得を始める (完了は待たない)。 */
  async overview(): Promise<Overview> {
    if (this.disposed) return this.state();
    const settings = await this.deps.readSettings();
    await this.sync(settings);
    if (!this.disposed && !this.running && (this.dirty || this.isDue(settings))) this.start();
    return this.state();
  }

  /** 取得を始めて、すぐに状態を返す。取得中なら何もしない。 */
  async refresh(): Promise<Overview> {
    if (this.disposed) return this.state();
    const settings = await this.deps.readSettings();
    await this.sync(settings);
    if (!this.disposed && !this.running) this.start();
    return this.state();
  }

  /** 取得は始めない。アカウントが切り替わっていたら古い値は返さない。 */
  async snapshot(): Promise<Snapshot | null> {
    if (this.disposed) return this.snapshotValue;
    await this.sync(await this.deps.readSettings());
    return this.snapshotValue;
  }

  /** 実行中の gh を止め、以後状態を更新しない。 */
  dispose(): void {
    this.disposed = true;
    this.controller?.abort();
  }

  private state(): Overview {
    const snap = this.snapshotValue;
    return {
      snapshot: snap
        ? {
            fetchedAt: snap.fetchedAt,
            login: snap.login,
            counts: snap.repos.reduce((sum, repo) => addCounts(sum, repo.counts), emptyCounts()),
          }
        : null,
      refreshing: this.running !== undefined,
      progress: this.running ? this.progress : undefined,
      error: this.error,
    };
  }

  /** 設定とアカウントの変化を反映する。古くなった取得は止める。 */
  private async sync(settings: DashboardSettings): Promise<void> {
    this.deps.gh.setConfiguredPath(settings.ghPath);
    const key = settingsKey(settings);
    const settingsChanged = this.appliedKey !== undefined && this.appliedKey !== key;
    if (settingsChanged) this.dirty = true;
    this.appliedKey = key;

    // 取得できない ("") 場合は不明扱いにして、一時的な失敗で捨てない。
    const user = await this.deps.gh.activeUser();
    if (this.disposed) return;
    const accountChanged = user !== "" && this.knownUser !== undefined && user !== this.knownUser;
    if (accountChanged) {
      this.snapshotValue = null;
      this.knownUser = undefined;
      this.error = undefined;
      this.dirty = true;
    }
    if (settingsChanged || accountChanged) this.lastFailureAt = undefined;

    if (this.running && (this.runKey !== key || (user !== "" && this.runUser !== "" && user !== this.runUser))) {
      this.stale = true;
      this.controller?.abort();
    }
  }

  private isDue(settings: DashboardSettings): boolean {
    const now = this.now();
    if (this.lastFailureAt !== undefined && now - this.lastFailureAt < RETRY_AFTER_FAILURE_MS) return false;
    if (!this.snapshotValue) return true;
    if (settings.refreshIntervalMinutes === 0) return false;
    const age = now - Date.parse(this.snapshotValue.fetchedAt);
    return !(age < settings.refreshIntervalMinutes * 60_000);
  }

  private start(): void {
    this.progress = undefined;
    this.running = this.run()
      .catch(() => {})
      .finally(() => {
        this.running = undefined;
        this.controller = undefined;
        this.progress = undefined;
      });
  }

  private async run(): Promise<void> {
    const events = this.deps.events;
    events?.onStart?.();
    const startedAt = this.now();
    let failure = "";
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (this.disposed) return;
      this.stale = false;
      this.dirty = false;
      const controller = new AbortController();
      this.controller = controller;
      // 非同期の読み取りより前に同期的に入れる。割り込んだ sync が誤って stale と判定しないため。
      this.runKey = this.appliedKey ?? "";
      this.runUser = "";
      try {
        const settings = await this.deps.readSettings();
        this.deps.gh.setConfiguredPath(settings.ghPath);
        const before = await this.deps.gh.activeUser(controller.signal);
        this.runUser = before;
        this.runKey = settingsKey(settings);
        const result = await this.scan(this.deps.gh, {
          includeArchived: settings.includeArchived,
          signal: controller.signal,
          onProgress: (progress) => {
            if (!this.disposed && !this.stale) this.progress = progress;
          },
        });
        if (this.disposed) return;
        const after = await this.deps.gh.activeUser(controller.signal);
        // 取得中にアカウントや設定が変わったら捨てて取り直す。
        if (this.stale || after !== before) {
          failure = "取得中にアカウントまたは設定が変わったため、取り直しました。";
          this.progress = undefined;
          continue;
        }
        this.snapshotValue = result;
        this.knownUser = before;
        this.error = undefined;
        this.lastFailureAt = undefined;
        events?.onDone?.(result, this.now() - startedAt);
        return;
      } catch (error) {
        if (this.disposed) return;
        if (this.stale) {
          this.progress = undefined;
          continue;
        }
        failure = firstLine(error instanceof Error ? error.message : String(error));
        break;
      }
    }
    if (this.disposed) return;
    this.error = failure || "取得に失敗しました。";
    if (this.runUser !== "") this.knownUser = this.runUser;
    this.lastFailureAt = this.now();
    events?.onError?.(this.error);
  }
}

function settingsKey(settings: DashboardSettings): string {
  return JSON.stringify([settings.ghPath, settings.includeArchived]);
}
