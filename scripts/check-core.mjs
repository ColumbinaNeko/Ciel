#!/usr/bin/env node
/**
 * scripts/check-core.mjs
 *
 * Ciel 纯模块的自动回归 + 轻量性能 sanity：
 *   1. 用项目已安装的 esbuild 把 media/ 与 main/library/ 两个入口打包到系统临时目录（mjs）；
 *   2. 动态 import 打包产物，通过 FakeAudio 工厂构造 MediaService（不触碰真实 DOM / 音频）；
 *   3. 用 node:assert/strict 逐项断言；任一失败继续跑完其余项，最终以退出码 0/1 结束。
 *
 * 运行：node scripts/check-core.mjs     （或 npm run check:core）
 * 不安装依赖、不写源码、不访问网络；临时目录在结束时清理。
 */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
// 从本脚本所在位置向上解析项目的 node_modules（esbuild 是 vite 的既有依赖）。
const esbuild = createRequire(import.meta.url)("esbuild");

/** 宽松的性能 sanity 预算；只拦截数量级退化，不是基准测试。 */
const PERF_BUDGET_MS = 5000;
const LARGE_SONG_COUNT = 20000;

const flush = () => new Promise((done) => setImmediate(done));

// ---------------------------------------------------------------------------
// FakeAudio：MediaService 真正用到的最小 HTMLAudioElement 替身。
// play() 成功时同步派发 play 事件（MediaService 的 onPlay 会据此置 playing=true），
// 也可通过 rejectNext 预设下一次 play() 的 rejection，用来模拟 no-audio。
// ---------------------------------------------------------------------------
class FakeAudio {
  constructor() {
    this._src = "";
    this._currentTime = 0;
    this._paused = true;
    this.duration = 180;
    this.readyState = 0;
    this.volume = 1;
    this.error = null;
    this.listeners = new Map();
    this.playCalls = 0;
    this.pauseCalls = 0;
    this.loadCalls = 0;
    this.srcWrites = 0;
    this.timeWrites = 0;
    this.removeCalls = [];
    this.rejectNext = [];
    this.failNextSeek = false;
    this.failSeek = false;
  }

  get src() {
    return this._src;
  }
  set src(value) {
    this._src = String(value);
    this.srcWrites += 1;
  }

  get currentTime() {
    return this._currentTime;
  }
  set currentTime(value) {
    const next = Number(value);
    if (!Number.isFinite(next)) throw new Error("FakeAudio.currentTime 只接受有限数值");
    if (this.failSeek || this.failNextSeek) {
      this.failNextSeek = false;
      throw new Error("FakeAudio.currentTime seek failed");
    }
    this._currentTime = next;
    this.timeWrites += 1;
  }

  get paused() {
    return this._paused;
  }

  play() {
    this.playCalls += 1;
    if (this.rejectNext.length > 0) return Promise.reject(this.rejectNext.shift());
    this._paused = false;
    this.emit("play");
    return Promise.resolve();
  }

  pause() {
    this.pauseCalls += 1;
    if (!this._paused) {
      this._paused = true;
      this.emit("pause");
    }
  }

  load() {
    this.loadCalls += 1;
  }

  removeAttribute(name) {
    this.removeCalls.push(name);
    if (name === "src") this._src = "";
  }

  addEventListener(type, listener) {
    let group = this.listeners.get(type);
    if (!group) {
      group = new Set();
      this.listeners.set(type, group);
    }
    group.add(listener);
  }

  removeEventListener(type, listener) {
    const group = this.listeners.get(type);
    if (group) group.delete(listener);
  }

  emit(type) {
    if (type === "loadedmetadata") this.readyState = 1;
    const group = this.listeners.get(type);
    if (!group) return;
    for (const listener of Array.from(group)) listener({ type, target: this });
  }
}

function countersOf(audio) {
  return {
    play: audio.playCalls,
    pause: audio.pauseCalls,
    src: audio.srcWrites,
    load: audio.loadCalls,
    time: audio.timeWrites,
  };
}

function makeTrack(id, extra = {}) {
  return {
    id,
    title: "Track " + id,
    artist: "Artist " + id,
    audioUrl: "https://audio.test/" + id + ".mp3",
    previewTimeMs: 1234,
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// 曲库 fixture
// ---------------------------------------------------------------------------
function makeDiff(name, keys, extra = {}) {
  return { file: name.replace(/\s+/g, "_") + ".osu", name, keys, od: 8, hp: 6, ...extra };
}

function makeSong(folder, title, artist, creator, updated, diffs, extra = {}) {
  return {
    folder,
    title,
    artist,
    creator,
    cover: null,
    audio: "audio/" + folder + ".mp3",
    updated,
    diffs,
    ...extra,
  };
}

/** 5 首具有不同文本、歌手、更新时间、键数与难度名的曲目（folder 唯一）。 */
function makeLibraryFixture() {
  return [
    makeSong("alpha/dance", "Crimson Dance", "Kumo", "Luna", 300, [
      makeDiff("Easy", 4),
      makeDiff("Stage Fright", 7),
    ]),
    makeSong("beta/night", "Midnight Echo", "Aster", "Rin", 100, [
      makeDiff("Normal", 4),
      makeDiff("EX", 9),
    ]),
    makeSong("gamma/waltz", "Glass Waltz", "Kumo", "Sora", 200, [
      makeDiff("Hard", 6),
      makeDiff("Lunatic", 10),
    ]),
    makeSong("delta/quiet", "Quiet Rain", "Mio", "Nao", 300, [makeDiff("Beginner", 2)]),
    makeSong("epsilon/echo", "Echo Chamber", "Kumo", "Luna", 400, []),
  ];
}

function makeLargeLibrary(count = LARGE_SONG_COUNT) {
  const songs = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const pad = String(i).padStart(5, "0");
    songs[i] = {
      folder: "perf/song-" + pad,
      title: "Perf Song " + pad,
      artist: "Artist " + (i % 400),
      creator: "Creator " + (i % 50),
      cover: null,
      audio: "audio/perf-" + pad + ".mp3",
      updated: i,
      diffs: [
        { file: "easy-" + pad + ".osu", name: "Easy " + pad, keys: 4, od: 7, hp: 5 },
        { file: "hard-" + pad + ".osu", name: "Hard " + pad, keys: 6, od: 8, hp: 6 },
        { file: "extra-" + pad + ".osu", name: "Extra " + pad, keys: 9, od: 9, hp: 7 },
      ],
    };
  }
  return songs;
}

function idsOf(songs) {
  return songs.map((song) => song.folder);
}

// ---------------------------------------------------------------------------
// 测试套件
// ---------------------------------------------------------------------------
async function runSuites(mediaMod, libraryMod) {
  const { MediaService, createPlayQueue, getQueueCurrent, pushQueueFront, stepQueueItem, updateQueueItem, withQueueCurrent } = mediaMod;
  const { buildSongIndex, querySongs, sortSongs, findSongByFolder, getSongsByArtist, flatDifficulties } = libraryMod;

  const perfNotes = [];
  const t = (name, fn) => ({ name, fn });

  function makeRig() {
    const created = [];
    const factory = () => {
      const audio = new FakeAudio();
      created.push(audio);
      return audio;
    };
    return { created, factory, service: new MediaService(factory) };
  }

  const suites = [
    // =====================================================================
    // 1. 队列纯函数
    // =====================================================================
    {
      name: "media/queue 纯函数",
      tests: [
        t("createPlayQueue：去重保留首次出现、建 Map 下标、不修改输入、处理空队列", () => {
          const items = [
            { id: "a", title: "A1" },
            { id: "b", title: "B1" },
            { id: "a", title: "A2" },
            { id: "c", title: "C" },
          ];
          const original = items.slice();
          const queue = createPlayQueue(items);
          assert.deepEqual(queue.items.map((item) => item.id), ["a", "b", "c"]);
          assert.equal(queue.items[0], items[0], "重复 key 应保留首次出现的条目引用");
          assert.equal(queue.items[1], items[1]);
          assert.equal(queue.items[2], items[3]);
          assert.deepEqual(Array.from(queue.indexByKey.entries()), [["a", 0], ["b", 1], ["c", 2]]);
          assert.equal(queue.currentKey, null);
          assert.equal(queue.keyOf(queue.items[0]), "a", "默认 key 取 item.id");
          assert.notEqual(queue.items, items, "应产生自己的数组");
          assert.deepEqual(items, original, "输入数组不应被修改");
          items.push({ id: "d", title: "D" });
          assert.equal(queue.items.length, 3, "之后修改输入数组不影响队列");

          const empty = createPlayQueue();
          assert.equal(empty.items.length, 0);
          assert.equal(empty.indexByKey.size, 0);
          assert.equal(empty.currentKey, null);
        }),

        t("withQueueCurrent / getQueueCurrent：定位当前项、无变化复用原引用、无效 key 归 null", () => {
          const a = { id: "a" };
          const b = { id: "b" };
          const c = { id: "c" };
          const q0 = createPlayQueue([a, b, c]);
          const q1 = withQueueCurrent(q0, "b");
          assert.notEqual(q1, q0);
          assert.equal(q1.currentKey, "b");
          assert.equal(q0.currentKey, null, "原队列不被修改");
          assert.equal(getQueueCurrent(q1), b);
          assert.equal(getQueueCurrent(q0), null);
          assert.equal(withQueueCurrent(q1, "b"), q1, "无变化应返回原引用");
          assert.equal(withQueueCurrent(q0, null), q0, "未定位队列设 null 无变化返回原引用");

          const missing = withQueueCurrent(q1, "missing");
          assert.equal(missing.currentKey, null);
          assert.notEqual(missing, q1);
          assert.equal(withQueueCurrent(q1, null).currentKey, null);

          const ghost = { ...q1, currentKey: "ghost" };
          assert.equal(getQueueCurrent(ghost), null, "currentKey 不在 Map 中时安全返回 null");
        }),

        t("stepQueueItem：环形 next/prev 回绕、单元素、未定位、失效 currentKey、空队列", () => {
          const a = { id: "a" };
          const b = { id: "b" };
          const c = { id: "c" };
          const start = withQueueCurrent(createPlayQueue([a, b, c]), "a");

          let step = stepQueueItem(start, "next");
          assert.equal(step.item, b);
          assert.equal(step.queue.currentKey, "b");
          step = stepQueueItem(step.queue, "next");
          assert.equal(step.item, c);
          step = stepQueueItem(step.queue, "next");
          assert.equal(step.item, a, "队尾 next 应回到队首");
          assert.equal(step.queue.currentKey, "a");
          step = stepQueueItem(step.queue, "previous");
          assert.equal(step.item, c, "队首 previous 应回到队尾");
          assert.equal(step.queue.currentKey, "c");
          step = stepQueueItem(step.queue, "previous");
          assert.equal(step.item, b);
          step = stepQueueItem(step.queue, "previous");
          assert.equal(step.item, a);
          assert.equal(start.currentKey, "a", "纯函数不应修改传入队列");
          assert.deepEqual(start.items.map((item) => item.id), ["a", "b", "c"]);

          const unpositioned = createPlayQueue([a, b, c]);
          assert.equal(stepQueueItem(unpositioned, "next").item, a, "未定位 next 从队首开始");
          assert.equal(stepQueueItem(unpositioned, "next").queue.currentKey, "a");
          assert.equal(stepQueueItem(unpositioned, "previous").item, c, "未定位 previous 从队尾开始");
          assert.equal(stepQueueItem(unpositioned, "previous").queue.currentKey, "c");

          const ghost = { ...withQueueCurrent(unpositioned, "b"), currentKey: "ghost" };
          assert.equal(stepQueueItem(ghost, "next").item, a, "失效 currentKey 的 next 从队首开始");
          assert.equal(stepQueueItem(ghost, "previous").item, c, "失效 currentKey 的 previous 从队尾开始");

          const single = withQueueCurrent(createPlayQueue([a]), "a");
          const singleNext = stepQueueItem(single, "next");
          assert.equal(singleNext.item, a);
          assert.equal(singleNext.queue, single, "单元素回到自身且 currentKey 未变，应复用原队列");
          assert.equal(stepQueueItem(single, "previous").queue, single);

          const empty = createPlayQueue([]);
          const emptyNext = stepQueueItem(empty, "next");
          assert.equal(emptyNext.item, null);
          assert.equal(emptyNext.queue, empty, "空队列返回原引用");
          assert.equal(stepQueueItem(empty, "previous").queue, empty);
        }),

        t("pushQueueFront：同 key 去重置顶、重建下标、currentKey 不变、原队列不变", () => {
          const a = { id: "a", v: 1 };
          const b = { id: "b", v: 1 };
          const c = { id: "c", v: 1 };
          const queue = withQueueCurrent(createPlayQueue([a, b, c]), "c");
          const c2 = { id: "c", v: 2 };
          const moved = pushQueueFront(queue, c2);
          assert.deepEqual(moved.items.map((item) => item.id), ["c", "a", "b"]);
          assert.equal(moved.items[0], c2, "同 key 旧条目被新传入对象替换");
          assert.equal(moved.currentKey, "c", "被移动的是当前项时 currentKey 仍指向该 key");
          assert.equal(getQueueCurrent(moved), c2, "当前项应解析到队首的新条目");
          assert.deepEqual(Array.from(moved.indexByKey.entries()), [["c", 0], ["a", 1], ["b", 2]]);
          assert.deepEqual(queue.items.map((item) => item.id), ["a", "b", "c"], "原队列顺序不变");
          assert.equal(queue.indexByKey.get("a"), 0);
          assert.equal(queue.currentKey, "c");
          for (let i = 0; i < moved.items.length; i += 1) {
            assert.equal(moved.indexByKey.get(moved.keyOf(moved.items[i])), i, "items 与 indexByKey 应一一对应");
          }

          const fresh = pushQueueFront(queue, { id: "x", v: 1 });
          assert.deepEqual(fresh.items.map((item) => item.id), ["x", "a", "b", "c"]);
          assert.deepEqual(Array.from(fresh.indexByKey.entries()), [["x", 0], ["a", 1], ["b", 2], ["c", 3]]);
          assert.equal(fresh.currentKey, "c");

          const head = createPlayQueue([a, b, c]);
          assert.equal(pushQueueFront(head, a), head, "同一对象已在队首应返回原队列");
          const replacedHead = pushQueueFront(head, { ...a, v: 9 });
          assert.equal(replacedHead.items[0].v, 9, "同 key 不同对象在队首时应替换");
          assert.deepEqual(replacedHead.items.map((item) => item.id), ["a", "b", "c"]);
          assert.deepEqual(Array.from(replacedHead.indexByKey.entries()), [["a", 0], ["b", 1], ["c", 2]]);
        }),

        t("updateQueueItem：原位替换同 key 条目、复用下标表、同引用/未知 key 返回原队列", () => {
          const a = { id: "a", v: 1 };
          const b = { id: "b", v: 1 };
          const c = { id: "c", v: 1 };
          const queue = withQueueCurrent(createPlayQueue([a, b, c]), "c");
          const b2 = { id: "b", v: 2 };
          const replaced = updateQueueItem(queue, b2);
          assert.notEqual(replaced, queue);
          assert.notEqual(replaced.items, queue.items);
          assert.deepEqual(replaced.items.map((item) => item.id), ["a", "b", "c"]);
          assert.equal(replaced.items[0], a);
          assert.equal(replaced.items[1], b2);
          assert.equal(replaced.items[2], c);
          assert.equal(replaced.indexByKey, queue.indexByKey, "位置未变，下标表可共享");
          assert.equal(replaced.currentKey, "c");
          assert.equal(queue.items[1], b, "原队列不被修改");
          assert.equal(updateQueueItem(queue, b), queue, "同引用无变化返回原队列");
          assert.equal(updateQueueItem(queue, { id: "missing" }), queue, "key 不在队列返回原队列");
        }),

        t("createPlayQueue 自定义 keyOf：分组去重并贯穿后续纯函数", () => {
          const keyOf = (item) => item.group;
          const x1 = { id: "1", group: "x" };
          const y = { id: "2", group: "y" };
          const x2 = { id: "3", group: "x" };
          const queue = createPlayQueue([x1, y, x2], keyOf);
          assert.deepEqual(queue.items.map((item) => item.id), ["1", "2"]);
          assert.deepEqual(Array.from(queue.indexByKey.entries()), [["x", 0], ["y", 1]]);
          assert.equal(queue.keyOf, keyOf, "队列应绑定传入的 keyOf");

          let step = stepQueueItem(queue, "next");
          assert.equal(step.item, x1);
          assert.equal(step.queue.currentKey, "x");
          step = stepQueueItem(step.queue, "next");
          assert.equal(step.item, y);
          assert.equal(step.queue.currentKey, "y");
          const back = stepQueueItem(step.queue, "previous");
          assert.equal(back.item, x1);
          assert.equal(back.queue.currentKey, "x");

          const moved = pushQueueFront(step.queue, y);
          assert.deepEqual(moved.items.map((item) => item.id), ["2", "1"]);
          assert.equal(moved.currentKey, "y");
          assert.equal(getQueueCurrent(moved), y);
        }),

        t("stepQueueItem：大队列步进结构共享且不复制 items/下标表（O(1) sanity）", () => {
          const items = Array.from({ length: LARGE_SONG_COUNT }, (_, i) => ({ id: "q" + i }));
          const queue = withQueueCurrent(createPlayQueue(items), "q0");
          const { items: sharedItems, indexByKey: sharedMap } = queue;
          let cursor = queue;
          let last = null;
          const started = performance.now();
          for (let i = 0; i < 100000; i += 1) {
            const step = stepQueueItem(cursor, "next");
            last = step.item;
            cursor = step.queue;
            assert.equal(cursor.items, sharedItems, "步进不应复制 items 数组");
            assert.equal(cursor.indexByKey, sharedMap, "步进不应重建下标表");
          }
          const elapsed = performance.now() - started;
          assert.equal(last.id, "q0", "走满 5 圈（100000 % 20000）回到起点");
          assert.equal(cursor.currentKey, "q0");
          assert.equal(cursor.indexByKey.size, LARGE_SONG_COUNT);
          assert.equal(cursor.items.length, LARGE_SONG_COUNT);
          const note = "stepQueueItem 大队列（20000 项）next×100000：" + elapsed.toFixed(1) + "ms（预算 " + PERF_BUDGET_MS + "ms）";
          perfNotes.push(note);
          assert.ok(elapsed < PERF_BUDGET_MS, "环形步进耗时异常：" + elapsed.toFixed(1) + "ms，超过 " + PERF_BUDGET_MS + "ms");
        }),
      ],
    },

    // =====================================================================
    // 2. MediaService 队列 API
    // =====================================================================
    {
      name: "MediaService 队列",
      tests: [
        t("setQueue：去重、currentId/快照 track 解析、非法 id 归 null，且不播放", async () => {
          const rig = makeRig();
          const { service } = rig;
          const a = makeTrack("a");
          const b = makeTrack("b");
          const c = makeTrack("c");
          const emptySnapshot = service.getSnapshot();

          service.setQueue([a, b, a, c]);
          let queue = service.getQueue();
          assert.deepEqual(queue.items.map((item) => item.id), ["a", "b", "c"]);
          assert.equal(queue.items[0], a, "同 id 保留首次出现的条目");
          assert.deepEqual(Array.from(queue.indexByKey.entries()), [["a", 0], ["b", 1], ["c", 2]]);
          assert.equal(queue.currentKey, null, "省略 currentId 且没有当前曲目时 currentKey 为 null");
          assert.equal(service.getSnapshot(), emptySnapshot, "setQueue 不应改快照");
          assert.equal(rig.created.length, 0, "setQueue 不应创建音频元素");

          service.setQueue([a, b, c], "b");
          assert.equal(service.getQueue().currentKey, "b");
          service.setQueue([a, b, c], "missing");
          assert.equal(service.getQueue().currentKey, null, "currentId 不在队列时归 null");

          service.playFromQueue(c);
          await flush();
          assert.equal(service.getSnapshot().track, c);
          service.setQueue([b, a, c]);
          assert.equal(service.getQueue().currentKey, "c", "省略 currentId 时沿用快照中的当前 track id");
          service.setQueue([a, b]);
          assert.equal(service.getQueue().currentKey, null, "当前曲目不在新队列时 currentKey 归 null");
          assert.equal(service.getSnapshot().track, c, "setQueue 不改变当前曲目/音频");
          assert.equal(service.getSnapshot().playing, true);
        }),

        t("空队列 next/previous 为 no-op：不创建音频、不改快照与队列引用", async () => {
          const rig = makeRig();
          const { service } = rig;
          const snapshot = service.getSnapshot();
          const queue = service.getQueue();
          service.next();
          service.previous();
          service.next({ owner: "menu", start: "preview" });
          await flush();
          assert.equal(service.getSnapshot(), snapshot, "快照引用应完全不变");
          assert.equal(service.getQueue(), queue, "队列引用应完全不变");
          assert.equal(rig.created.length, 0, "不应延迟创建音频元素");
          assert.equal(service.getSnapshot().track, null);

          service.setQueue([]);
          const emptyQueue = service.getQueue();
          service.next();
          service.previous();
          await flush();
          assert.equal(service.getQueue(), emptyQueue);
          assert.equal(service.getSnapshot(), snapshot);
          assert.equal(rig.created.length, 0);
        }),

        t("playFromQueue：不在队列的曲目去重置顶、定位 currentKey、默认 library + start 播放", async () => {
          const rig = makeRig();
          const { service } = rig;
          const a = makeTrack("a");
          const b = makeTrack("b", { previewTimeMs: 7000 });
          service.setQueue([a]);

          service.playFromQueue(b);
          await flush();
          const queue = service.getQueue();
          assert.deepEqual(queue.items.map((item) => item.id), ["b", "a"], "不在队列中的曲目应被放到队首");
          assert.equal(queue.items[0], b);
          assert.equal(queue.items[1], a);
          assert.equal(queue.currentKey, "b");
          assert.deepEqual(Array.from(queue.indexByKey.entries()), [["b", 0], ["a", 1]]);
          assert.equal(getQueueCurrent(queue), b);

          const snapshot = service.getSnapshot();
          assert.equal(snapshot.track, b);
          assert.equal(snapshot.owner, "library", "默认 owner 为 library");
          assert.equal(snapshot.playing, true);
          assert.equal(snapshot.error, null);
          assert.equal(snapshot.positionMs, 0, "默认 start=start，即使曲目带 previewTimeMs 也从 0 开始");
          assert.equal(rig.created.length, 1);
          assert.equal(rig.created[0].src, b.audioUrl);
          assert.equal(rig.created[0].currentTime, 0);
        }),

        t("playFromQueue：已在队列的曲目原位刷新同 id 条目并定位当前，不移动位置（可覆盖 opts）", async () => {
          const rig = makeRig();
          const { service } = rig;
          const a = makeTrack("a");
          const b = makeTrack("b");
          const c = makeTrack("c");
          const d = makeTrack("d");
          service.setQueue([a, b, c, d], "a");
          const c2 = { ...c, title: "Track C refreshed", audioUrl: "https://audio.test/c-v2.mp3", previewTimeMs: 2500 };

          service.playFromQueue(c2);
          await flush();
          let queue = service.getQueue();
          assert.deepEqual(queue.items.map((item) => item.id), ["a", "b", "c", "d"], "已在队列的曲目不应被移动");
          assert.equal(queue.items[0], a);
          assert.equal(queue.items[1], b);
          assert.equal(queue.items[2], c2, "同 id 条目应被传入的 track 原位替换");
          assert.equal(queue.items[3], d);
          assert.equal(queue.currentKey, "c", "currentKey 应定位到播放曲目");
          assert.equal(getQueueCurrent(queue), c2);
          assert.deepEqual(Array.from(queue.indexByKey.entries()), [["a", 0], ["b", 1], ["c", 2], ["d", 3]]);

          let snapshot = service.getSnapshot();
          assert.equal(snapshot.track, c2);
          assert.equal(snapshot.owner, "library");
          assert.equal(snapshot.playing, true);
          assert.equal(snapshot.positionMs, 0, "默认 start=start");
          assert.equal(rig.created.length, 1);
          assert.equal(rig.created[0].src, c2.audioUrl, "应播放刷新后的 audioUrl");

          service.playFromQueue(b, { owner: "preview", start: "preview" });
          await flush();
          queue = service.getQueue();
          assert.deepEqual(queue.items.map((item) => item.id), ["a", "b", "c", "d"], "再次播放已有曲目仍不重排队列");
          assert.equal(queue.items[1], b, "同引用已在队列，条目对象不变");
          assert.equal(queue.currentKey, "b");
          snapshot = service.getSnapshot();
          assert.equal(snapshot.track, b);
          assert.equal(snapshot.owner, "preview", "opts.owner 应透传给 play");
          assert.equal(snapshot.positionMs, 1234, "start=preview 应使用 b.previewTimeMs");
          assert.equal(rig.created[0].currentTime, 1.234);
          assert.equal(rig.created.length, 1, "始终复用同一个音频元素");
        }),

        t("setPlaybackRate / setPreservesPitch 必须更新快照（否则编辑器时钟仍按 1x 走，倍速下轨道会周期性回跳）", async () => {
          const rig = makeRig();
          const { service } = rig;
          const before = service.getSnapshot();
          service.setPlaybackRate(0.5);
          const after = service.getSnapshot();
          assert.notEqual(after, before, "改变倍率应换快照对象");
          assert.equal(after.playbackRate, 0.5);
          service.setPreservesPitch(false);
          const after2 = service.getSnapshot();
          assert.notEqual(after2, after, "改变保持音高应换快照对象");
          assert.equal(after2.preservesPitch, false);
          assert.equal(after2.playbackRate, 0.5);
          service.playFromQueue(makeTrack("a"));
          await flush();
          const audio = rig.created[0];
          assert.equal(audio.playbackRate, 0.5, "倍率应立即应用到音频元素");
          assert.equal(audio.preservesPitch, false);
        }),

        t("next/previous 环形步进并播放：队尾→队首、队首→队尾、不改队列顺序", async () => {
          const rig = makeRig();
          const { service } = rig;
          const tracks = ["a", "b", "c"].map((id) => makeTrack(id));
          const [a, b, c] = tracks;
          const byId = new Map(tracks.map((item) => [item.id, item]));
          service.setQueue(tracks);
          service.playFromQueue(b);
          await flush();

          const assertCurrent = async (id) => {
            await flush();
            const snapshot = service.getSnapshot();
            const queue = service.getQueue();
            assert.equal(snapshot.track, byId.get(id));
            assert.equal(snapshot.playing, true);
            assert.equal(snapshot.owner, "library");
            assert.equal(snapshot.positionMs, 0);
            assert.equal(snapshot.error, null);
            assert.equal(queue.currentKey, id);
            assert.equal(rig.created.length, 1);
            assert.equal(rig.created[0].src, byId.get(id).audioUrl);
            assert.equal(rig.created[0].paused, false);
          };

          await assertCurrent("b");
          service.next();
          await assertCurrent("c");
          service.next();
          await assertCurrent("a");
          service.previous();
          await assertCurrent("c");
          service.previous();
          await assertCurrent("b");
          service.previous();
          await assertCurrent("a");
          service.next();
          await assertCurrent("b");
          assert.deepEqual(service.getQueue().items.map((item) => item.id), ["a", "b", "c"], "步进不应改变队列顺序");
          assert.equal(rig.created.length, 1, "步进播放应复用同一音频元素");
        }),

        t("未定位队列：next 从队首、previous 从队尾开始并播放", async () => {
          const tracks = ["a", "b", "c"].map((id) => makeTrack(id));

          let rig = makeRig();
          rig.service.setQueue(tracks.slice());
          rig.service.next();
          assert.deepEqual(rig.service.getQueue().items.map((item) => item.id), ["a", "b", "c"]);
          assert.equal(rig.service.getQueue().currentKey, "a", "未定位 next 应定位队首");
          await flush();
          assert.equal(rig.service.getSnapshot().track, tracks[0]);
          assert.equal(rig.service.getSnapshot().playing, true);
          assert.equal(rig.created[0].src, tracks[0].audioUrl);

          rig = makeRig();
          rig.service.setQueue(tracks.slice(), "missing");
          rig.service.previous();
          assert.equal(rig.service.getQueue().currentKey, "c", "失效 currentId 的 previous 应定位队尾");
          await flush();
          assert.equal(rig.service.getSnapshot().track, tracks[2]);
          assert.equal(rig.service.getSnapshot().playing, true);
          assert.equal(rig.created[0].src, tracks[2].audioUrl);
        }),
      ],
    },

    // =====================================================================
    // 3. 场景流转（enterEditor / exitEditor）——注入 FakeAudio
    // =====================================================================
    {
      name: "MediaService 场景流转（FakeAudio）",
      tests: [
        t("enterEditor：暂停并同步实时进度、保留 track/error、暂停播放请求、重复调用幂等", async () => {
          const rig = makeRig();
          const { service } = rig;
          const track = makeTrack("a");
          service.play(track, { owner: "library" });
          await flush();
          const audio = rig.created[0];
          assert.ok(audio, "注入的工厂应被用于创建音频元素");
          assert.equal(service.getSnapshot().playing, true);

          service.seek(12345);
          assert.equal(service.getSnapshot().positionMs, 12345);
          audio.currentTime = 15.5; // 模拟播放已推进，但 timeupdate 尚未派发
          const before = countersOf(audio);

          service.enterEditor();
          const snapshot = service.getSnapshot();
          assert.equal(snapshot.playing, false);
          assert.equal(snapshot.owner, "editor");
          assert.equal(snapshot.track, track, "应保留当前曲目");
          assert.equal(snapshot.positionMs, 15500, "暂停时应同步元素实时位置");
          assert.equal(snapshot.error, null, "应保留 error");
          assert.equal(audio.paused, true);
          assert.equal(audio.pauseCalls, before.pause + 1, "enterEditor 应恰好 pause 一次");
          assert.equal(audio.playCalls, before.play, "enterEditor 不应调用 play");
          assert.equal(audio.srcWrites, before.src, "enterEditor 不应切换音源");
          assert.equal(audio.loadCalls, before.load, "enterEditor 不应重新加载");
          assert.equal(audio.currentTime, 15.5, "底层进度应保留");

          service.enterEditor();
          const again = service.getSnapshot();
          assert.equal(again, snapshot, "重复 enterEditor 应幂等（快照引用不变）");
          assert.equal(again.playing, false);
          assert.equal(again.owner, "editor");
          assert.equal(again.track, track);
          assert.equal(again.positionMs, 15500);
          assert.equal(audio.playCalls, before.play, "重复进入也不应开始播放");
          assert.equal(audio.srcWrites, before.src);
        }),

        t("exitEditor：playing 时只交接 owner，不额外 pause/play/换源，同 track 同位置继续", async () => {
          const rig = makeRig();
          const { service } = rig;
          const track = makeTrack("a", { previewTimeMs: 9000 });
          service.play(track, { owner: "library" });
          await flush();
          const audio = rig.created[0];
          service.seek(4321);
          service.enterEditor();
          assert.equal(service.getSnapshot().playing, false);
          assert.equal(service.getSnapshot().owner, "editor");

          // 在编辑器中从暂停处续播（owner 仍是 editor），构造 exitEditor 的 playing 分支。
          service.toggle();
          await flush();
          const before = service.getSnapshot();
          assert.equal(before.playing, true);
          assert.equal(before.owner, "editor");
          assert.equal(before.track, track);
          assert.equal(before.positionMs, 4321);
          const callsBefore = countersOf(audio);

          service.exitEditor();
          await flush();
          const after = service.getSnapshot();
          assert.equal(after.owner, "library");
          assert.equal(after.playing, true, "播放中退出编辑器不应暂停");
          assert.equal(after.track, before.track, "应保持同一 track");
          assert.equal(after.positionMs, before.positionMs, "应保持同一位置");
          assert.equal(after.error, before.error);
          assert.deepEqual(after, { ...before, owner: "library" }, "除 owner 外快照字段都不应变");

          assert.equal(audio.playCalls, callsBefore.play, "playing 分支不应额外 play");
          assert.equal(audio.pauseCalls, callsBefore.pause, "playing 分支不应额外 pause");
          assert.equal(audio.srcWrites, callsBefore.src, "playing 分支不应更换音源");
          assert.equal(audio.loadCalls, callsBefore.load, "playing 分支不应重新加载");
          assert.equal(audio.timeWrites, callsBefore.time, "playing 分支不应重设进度");
          assert.equal(audio.currentTime, 4.321);
          assert.equal(audio.paused, false);
          assert.equal(rig.created.length, 1, "不应创建新的音频元素");
        }),

        t("exitEditor：paused 时保持暂停与原位置，不自动起播预览", async () => {
          const rig = makeRig();
          const { service } = rig;
          const previewUrl = "https://audio.test/a-preview.mp3";
          const track = makeTrack("a", { audioUrl: previewUrl, previewTimeMs: 42500 });
          service.play(track, { owner: "library" });
          await flush();
          const audio = rig.created[0];
          service.seek(8000);
          service.enterEditor();
          const paused = service.getSnapshot();
          assert.equal(paused.playing, false);
          assert.equal(paused.positionMs, 8000);
          const callsBefore = countersOf(audio);
          service.exitEditor();
          await flush();
          const snapshot = service.getSnapshot();
          assert.equal(snapshot.playing, false, "暂停态退出应保持暂停");
          assert.equal(snapshot.owner, "library");
          assert.equal(snapshot.track, track);
          assert.equal(snapshot.positionMs, 8000, "应保持暂停位置");
          assert.equal(audio.paused, true);
          assert.equal(audio.playCalls, callsBefore.play, "不应自动起播");
          assert.equal(audio.srcWrites, callsBefore.src, "不应重设音源");
          assert.equal(audio.loadCalls, callsBefore.load);
        }),

        t("exitEditor：previewTimeMs 缺省/NaN/负数同样保持暂停，不归零起播", async () => {
          const cases = [
            ["缺省", undefined],
            ["NaN", Number.NaN],
            ["负数", -500],
          ];
          for (const [label, previewTimeMs] of cases) {
            const rig = makeRig();
            const { service } = rig;
            const track = makeTrack("p", { previewTimeMs });
            service.play(track, { owner: "library" });
            await flush();
            service.enterEditor();
            const audio = rig.created[0];
            service.exitEditor();
            await flush();
            const snapshot = service.getSnapshot();
            assert.equal(snapshot.playing, false, label + "：应保持暂停");
            assert.equal(snapshot.owner, "library", label + "：owner 应为 library");
            assert.equal(snapshot.track, track, label + "：应保持同一 track");
            assert.equal(snapshot.positionMs, 0, label + "：位置不变");
            assert.equal(audio.paused, true, label + "：底层应保持暂停");
            assert.equal(rig.created.length, 1, label + "：应复用音频元素");
          }
        }),

        t("exitEditor：无 audioUrl（null/空串/全空白）不播放，只交接 owner 并保留 track/error", async () => {
          for (const audioUrl of [null, "", "   "]) {
            const rig = makeRig();
            const { service } = rig;
            const track = makeTrack("none", { audioUrl });
            service.play(track, { owner: "editor" });
            await flush();
            const before = service.getSnapshot();
            assert.equal(before.playing, false);
            assert.equal(before.owner, "editor");
            assert.equal(before.track, track);
            assert.equal(before.error, "no-audio");
            assert.equal(before.positionMs, 0);
            assert.equal(rig.created.length, 0, "无音源时 play 不应创建音频元素");

            service.exitEditor();
            await flush();
            const after = service.getSnapshot();
            assert.equal(after.owner, "library");
            assert.equal(after.playing, false, "无音源时退出编辑器不应开始播放");
            assert.equal(after.track, before.track);
            assert.equal(after.error, "no-audio", "error 应保留");
            assert.equal(after.positionMs, before.positionMs);
            assert.deepEqual(after, { ...before, owner: "library" }, "除 owner 外快照应保持不变");
            assert.equal(rig.created.length, 0, "退出编辑器不应创建音频或尝试播放");
          }
        }),

        t("exitEditor：error === no-audio 即使有 audioUrl 也不重试播放", async () => {
          const audio = new FakeAudio();
          audio.rejectNext.push({ name: "no-audio" });
          const service = new MediaService(() => audio);
          const track = makeTrack("bad");
          service.play(track, { owner: "editor" });
          await flush();
          const before = service.getSnapshot();
          assert.equal(before.playing, false);
          assert.equal(before.owner, "editor");
          assert.equal(before.track, track);
          assert.equal(before.error, "no-audio", "底层 play() 异步拒绝应写入 error=no-audio");
          assert.equal(before.positionMs, 0);
          assert.equal(audio.src, track.audioUrl, "此时曲目仍有非空 audioUrl");
          assert.equal(audio.playCalls, 1);
          const callsBefore = countersOf(audio);

          service.exitEditor();
          await flush();
          const after = service.getSnapshot();
          assert.equal(after.owner, "library");
          assert.equal(after.playing, false);
          assert.equal(after.track, before.track);
          assert.equal(after.error, "no-audio", "error 应原样保留");
          assert.deepEqual(after, { ...before, owner: "library" });
          assert.equal(audio.playCalls, callsBefore.play, "error=no-audio 时 exitEditor 不应再次调用 play");
          assert.equal(audio.pauseCalls, callsBefore.pause, "error=no-audio 时 exitEditor 不应 pause");
          assert.equal(audio.srcWrites, callsBefore.src);
          assert.equal(audio.loadCalls, callsBefore.load);
        }),

        t("exitEditor：没有当前曲目（track=null）只交接 owner、不创建音频", async () => {
          const rig = makeRig();
          const { service } = rig;
          service.handoff("editor");
          const before = service.getSnapshot();
          assert.equal(before.track, null);
          assert.equal(before.playing, false);

          service.exitEditor();
          const after = service.getSnapshot();
          assert.equal(after.owner, "library");
          assert.equal(after.track, null);
          assert.equal(after.playing, false);
          assert.deepEqual(after, { ...before, owner: "library" });
          assert.equal(rig.created.length, 0, "无当前曲目不应创建音频");
          assert.equal(service.getQueue().items.length, 0);
        }),

        t("播完停止：editor owner 在 repeatAll / repeatOne / sequential 下 ended 都停住，不自动下一首或重播", async () => {
          for (const mode of ["repeatAll", "repeatOne", "sequential"]) {
            const rig = makeRig();
            const { service } = rig;
            const a = makeTrack("a");
            const b = makeTrack("b");
            service.setQueue([a, b], "a");
            service.setPlayMode(mode);
            service.playFromQueue(a, { owner: "editor" });
            await flush();
            const audio = rig.created[0];
            assert.equal(service.getSnapshot().playing, true, mode + "：应先处于播放中");
            const playCalls = audio.playCalls;
            audio.currentTime = 180;
            audio.emit("ended");
            const snap = service.getSnapshot();
            assert.equal(snap.playing, false, mode + "：editor 播完应停止");
            assert.equal(snap.track, a, mode + "：不应切到下一首");
            assert.equal(snap.owner, "editor");
            assert.equal(service.getQueue().currentKey, "a", mode + "：队列当前项不应前进");
            assert.equal(audio.playCalls, playCalls, mode + "：不应再次 play（不重播/不下一首）");
            assert.equal(snap.positionMs, 180000, mode + "：应停在曲末");
            assert.equal(snap.durationMs, 180000);
            service.toggle();
            await flush();
            const replay = service.getSnapshot();
            assert.equal(replay.playing, true, mode + "：播完停止后再按播放应从曲首重播");
            assert.equal(replay.positionMs, 0);
            assert.equal(audio.currentTime, 0);
            assert.equal(audio.paused, false);
          }
        }),

        t("连续切歌忽略旧 ended，释放后清空监听与音源", async () => {
          const { service, created } = makeRig();
          const tracks = Array.from({ length: 100 }, (_, i) => makeTrack(String(i)));
          service.setQueue(tracks);
          service.setPlayMode("repeatAll");
          for (const track of tracks) service.playFromQueue(track);
          await flush();
          assert.equal(created.length, 1);
          const audio = created[0];
          audio.ended = false;
          audio.emit("ended");
          assert.equal(service.getSnapshot().track, tracks[99]);
          audio.ended = true;
          audio.emit("ended");
          assert.equal(service.getSnapshot().track, tracks[0]);
          service.dispose();
          await flush();
          assert.equal(audio.src, "");
          assert.equal(service.getSnapshot().track, null);
          for (const group of audio.listeners.values()) assert.equal(group.size, 0);
        }),

        t("曲库列表循环只有一个音源时重播当前难度，顺序播放仍停止", async () => {
          for (const mode of ["repeatAll", "sequential"]) {
            for (const shared of [false, true]) {
              const { service, created } = makeRig();
              const a = makeTrack("a");
              service.setQueue(shared ? [a, { ...a, id: "b" }] : [a], "a");
              service.setPlayMode(mode);
              service.playFromQueue(a);
              await flush();
              created[0].currentTime = 180;
              created[0].emit("ended");
              await flush();
              const snap = service.getSnapshot();
              assert.equal(snap.track, a);
              assert.equal(snap.playing, mode === "repeatAll");
              if (mode === "repeatAll") assert.equal(created[0].currentTime, 0);
            }
          }
        }),

        t("播完停止只限 editor：library owner 仍按模式自动下一首", async () => {
          const rig = makeRig();
          const { service } = rig;
          const a = makeTrack("a");
          const b = makeTrack("b");
          service.setQueue([a, b], "a");
          service.setPlayMode("repeatAll");
          service.playFromQueue(a, { owner: "library" });
          await flush();
          const audio = rig.created[0];
          audio.currentTime = 180;
          audio.emit("ended");
          await flush();
          const snap = service.getSnapshot();
          assert.equal(snap.track, b, "library 播完仍应自动下一首");
          assert.equal(snap.owner, "library");
          assert.equal(snap.playing, true);
          assert.equal(audio.src, b.audioUrl, "下一首应切到 b 的音频");
        }),
      ],
    },

    // =====================================================================
    // 3b. 起播定位与 seek 结果（F4/F5）——未就绪先 seek 再播放 / seek 失败不锁时钟
    // =====================================================================
    {
      name: "MediaService 起播定位与 seek 结果（F4/F5）",
      tests: [
        t("切歌、停止和销毁后不继承旧音源的定位等待", () => {
          const { service } = makeRig();
          service.play(makeTrack("a"));
          service.seek(4000);
          assert.equal(service.isSeekInFlight(), true);
          service.play(makeTrack("b"));
          assert.equal(service.isSeekInFlight(), false);
          service.seek(3000);
          service.stop();
          assert.equal(service.isSeekInFlight(), false);
          service.play(makeTrack("c"));
          service.seek(2000);
          service.dispose();
          assert.equal(service.isSeekInFlight(), false);
        }),
        t("预听失败后丢弃迟到的元数据起播请求，允许手动重试", async () => {
          const rig = makeRig();
          rig.service.play(makeTrack("broken"), { startAtMs: 5000 });
          const audio = rig.created[0];
          audio.error = { code: 3, message: "decode failed" };
          audio.emit("error");
          assert.equal(rig.service.getSnapshot().error, "decode failed");
          audio.error = null;
          audio.emit("loadedmetadata");
          assert.equal(audio.playCalls, 0);
          rig.service.toggle();
          await flush();
          assert.equal(audio.playCalls, 1);
        }),
        t("F4: 元数据未就绪时 play({startAtMs}) 先记 pendingSeek，loadedmetadata 落位后才开始播放", async () => {
          const rig = makeRig();
          const { service } = rig;
          const track = makeTrack("a");
          service.play(track, { owner: "editor", startAtMs: 5000 });
          const audio = rig.created[0];
          assert.equal(service.getSnapshot().positionMs, 5000, "快照应记录目标位置");
          assert.equal(service.getSnapshot().playing, false, "未就绪时不应先出声");
          assert.equal(audio.playCalls, 0, "load 后、元数据就绪前不应调用 audio.play()");
          assert.equal(audio.currentTime, 5, "起播位置应为 startAtMs（毫秒→秒）");
          await flush();
          assert.equal(service.getSnapshot().playing, false, "flush 后仍未出声");
          assert.equal(audio.playCalls, 0);
          audio.emit("loadedmetadata");
          await flush();
          assert.equal(audio.currentTime, 5, "元数据就绪后应落在目标位置");
          assert.equal(audio.playCalls, 1, "落位后才调用 play()");
          assert.equal(service.getSnapshot().playing, true);
          assert.equal(service.getSnapshot().positionMs, 5000);
          assert.equal(service.getSnapshot().owner, "editor");
        }),

        t("F4: startAtMs 优先于 preview 且超长时夹到音频时长；已有 metadata 的直接起播", async () => {
          const rig = makeRig();
          const { service } = rig;
          const track = makeTrack("a", { previewTimeMs: 1111 });
          service.play(track, { owner: "editor", start: "preview", startAtMs: 500000 });
          const audio = rig.created[0];
          assert.equal(audio.playCalls, 0);
          audio.emit("loadedmetadata");
          await flush();
          assert.equal(audio.currentTime, 180, "超长 startAtMs 应夹到时长 180s");
          assert.equal(service.getSnapshot().positionMs, 180000);
          assert.equal(audio.playCalls, 1);

          const rig2 = makeRig();
          const { service: service2 } = rig2;
          const readyAudio = new FakeAudio();
          readyAudio.readyState = 1;
          const service3 = new MediaService(() => readyAudio);
          service3.play(makeTrack("b"), { owner: "editor", startAtMs: 2500 });
          await flush();
          assert.equal(readyAudio.currentTime, 2.5);
          assert.equal(readyAudio.playCalls, 1, "已有 metadata 时应立即播放");
          assert.equal(service3.getSnapshot().playing, true);
          assert.equal(rig2.created.length, 0);
        }),

        t("F5: seek 赋值抛错返回失败结果、不锁时钟也不清原 pendingSeek；成功后返回成功并覆盖 pending", async () => {
          const rig = makeRig();
          const { service } = rig;
          const track = makeTrack("a");
          service.play(track, { owner: "editor", startAtMs: 5000 });
          const audio = rig.created[0];
          audio.failNextSeek = true;
          const failed = service.seek(9000);
          assert.equal(failed.ok, false, "赋值抛错应返回失败结果");
          assert.equal(service.getSnapshot().positionMs, 5000, "失败时快照位置不应锁到未成功的目标");
          assert.equal(service.isSeekInFlight(), false, "失败不应开始 seek 等待锁");
          audio.emit("loadedmetadata");
          await flush();
          assert.equal(audio.currentTime, 5, "原 pendingSeek(5000) 不应被失败的 seek 清掉");
          assert.equal(service.getSnapshot().positionMs, 5000);
          assert.equal(audio.playCalls, 1, "落位后才开始播放");
          const ok = service.seek(3000);
          assert.equal(ok.ok, true, "成功的 seek 应返回成功");
          assert.equal(service.getSnapshot().positionMs, 3000);
          assert.equal(audio.currentTime, 3);
          assert.equal(service.isSeekInFlight(), true, "成功后应有 seek 等待锁");
          audio.emit("loadedmetadata");
          await flush();
          assert.equal(audio.currentTime, 3, "成功 seek 后 pendingSeek 已清，迟到 metadata 不应把位置拨回 5s");
          assert.equal(service.getSnapshot().positionMs, 3000);
        }),

        t("F5: 无音源/无曲目/非有限值 seek 返回失败且不改状态", async () => {
          const rig = makeRig();
          const { service } = rig;
          const first = service.seek(1000);
          assert.equal(first.ok, false);
          service.play(makeTrack("a"), { owner: "editor" });
          const audio = rig.created[0];
          const before = service.getSnapshot();
          const invalid = service.seek(Number.NaN);
          assert.equal(invalid.ok, false);
          assert.equal(service.getSnapshot(), before);
          assert.equal(audio.currentTime, 0);
        }),

        t("ui-review: loadedmetadata 落位失败后有限重试并成功起播", async () => {
          const rig = makeRig();
          const { service } = rig;
          service.play(makeTrack("a"), { owner: "editor", startAtMs: 5000 });
          const audio = rig.created[0];
          audio.failNextSeek = true;
          audio.emit("loadedmetadata");
          await flush();
          assert.equal(audio.playCalls, 0, "落位失败时不应提前出声");
          assert.equal(service.getSnapshot().playing, false);
          await new Promise((resolve) => setTimeout(resolve, 150));
          await flush();
          assert.equal(audio.currentTime, 5, "重试应落到目标位置");
          assert.equal(audio.playCalls, 1, "重试落位成功后应开始播放");
          assert.equal(service.getSnapshot().playing, true);
        }),

        t("ui-review: 多次落位失败耗尽重试后兜底起播，不永久挂起", async () => {
          const rig = makeRig();
          const { service } = rig;
          service.play(makeTrack("a"), { owner: "editor", startAtMs: 5000 });
          const audio = rig.created[0];
          audio.failSeek = true;
          audio.emit("loadedmetadata");
          await flush();
          assert.equal(audio.playCalls, 0, "重试期间不应提前出声");
          await new Promise((resolve) => setTimeout(resolve, 500));
          await flush();
          assert.equal(audio.playCalls, 1, "重试耗尽后必须兜底起播");
          assert.equal(service.getSnapshot().playing, true);
          assert.equal(service.getSnapshot().positionMs, Math.round(audio.currentTime * 1000), "兜底起播的进度应对齐元素真实位置");
        }),
      ],
    },

    // =====================================================================
    // 3c. 同音频队列上/下一首回绕重播（F3）
    // =====================================================================
    {
      name: "MediaService 同音频队列步进（F3）",
      tests: [
        t("F3: 同音频多难度队列按 next/previous 回绕重播当前，不无响应", async () => {
          const rig = makeRig();
          const { service } = rig;
          const a = makeTrack("a");
          const a2 = makeTrack("a2", { audioUrl: a.audioUrl });
          service.setQueue([a, a2], "a");
          service.playFromQueue(a);
          await flush();
          const audio = rig.created[0];
          const playsBefore = audio.playCalls;
          audio.currentTime = 30;
          service.next();
          await flush();
          assert.equal(audio.playCalls, playsBefore + 1, "next 应回绕重播当前而非无响应");
          assert.equal(service.getSnapshot().track, a, "同音频队列回绕到当前项");
          assert.equal(service.getSnapshot().playing, true);
          assert.equal(audio.currentTime, 0, "回绕重播从曲首开始");
          assert.equal(service.getQueue().currentKey, "a");
          audio.currentTime = 20;
          service.previous();
          await flush();
          assert.equal(audio.playCalls, playsBefore + 2, "previous 同样回绕重播");
          assert.equal(service.getSnapshot().playing, true);
          assert.equal(audio.currentTime, 0);
          assert.equal(service.getQueue().currentKey, "a");
        }),

        t("F3: 顺序模式单曲/同音频队列 next 重播当前；有其它音频的队列到边界仍无操作", async () => {
          let rig = makeRig();
          let service = rig.service;
          const solo = makeTrack("solo");
          service.setQueue([solo], "solo");
          service.setPlayMode("sequential");
          service.playFromQueue(solo);
          await flush();
          let audio = rig.created[0];
          let playsBefore = audio.playCalls;
          audio.currentTime = 10;
          service.next();
          await flush();
          assert.equal(audio.playCalls, playsBefore + 1, "单曲队列 next 应重播当前");
          assert.equal(service.getSnapshot().playing, true);
          assert.equal(service.getSnapshot().track, solo);
          assert.equal(audio.currentTime, 0);

          rig = makeRig();
          service = rig.service;
          const a = makeTrack("a");
          const b = makeTrack("b");
          service.setQueue([a, b], "b");
          service.setPlayMode("sequential");
          service.playFromQueue(b);
          await flush();
          audio = rig.created[0];
          playsBefore = audio.playCalls;
          service.next();
          await flush();
          assert.equal(audio.playCalls, playsBefore, "顺序模式到队尾不应重播");
          assert.equal(service.getSnapshot().track, b);
          assert.equal(service.getQueue().currentKey, "b");
        }),
      ],
    },

    // =====================================================================
    // 4. 曲库索引与查询
    // =====================================================================
    {
      name: "main/library 索引与查询",
      tests: [
        t("buildSongIndex：all 浅拷贝、byFolder/byArtist/searchText 长度与内容正确、不修改输入", () => {
          const songs = makeLibraryFixture();
          const [s1, s2, s3, s4, s5] = songs;
          const index = buildSongIndex(songs);
          assert.equal(index.all.length, 5);
          assert.deepEqual(idsOf(index.all), idsOf(songs));
          assert.notEqual(index.all, songs, "all 应是输入数组的浅拷贝");
          assert.equal(index.all[0], s1, "all 保留原元素引用");
          assert.equal(index.all[0], songs[0], "all 保留原元素引用");
          assert.ok(index.byFolder instanceof Map);
          assert.ok(index.byArtist instanceof Map);
          assert.ok(index.searchText instanceof Map);

          assert.equal(index.byFolder.size, 5, "byFolder 长度应为 5 首唯一 folder");
          for (const song of songs) assert.equal(index.byFolder.get(song.folder), song);
          assert.equal(index.byFolder.get("missing"), undefined);

          assert.equal(index.byArtist.size, 3, "byArtist 长度应为 3 个独立歌手");
          assert.deepEqual(index.byArtist.get("Kumo"), [s1, s3, s5], "组内保持输入顺序");
          assert.deepEqual(index.byArtist.get("Aster"), [s2]);
          assert.deepEqual(index.byArtist.get("Mio"), [s4]);
          assert.equal(index.byArtist.get("kumo"), undefined, "byArtist 按原始字符串分组（大小写敏感）");

          assert.equal(index.searchText.size, 5, "searchText 长度应为 5 首唯一 folder");
          for (const song of songs) {
            assert.ok(index.searchText.has(song.folder), "searchText 应包含 " + song.folder);
            assert.equal(index.searchText.get(song.folder), index.searchText.get(song.folder).toLowerCase());
          }

          songs.push(makeSong("zeta/new", "New", "New", "New", 1, []));
          songs[0] = { ...songs[0], folder: "changed" };
          assert.equal(index.all.length, 5, "push 输入数组不应影响索引长度");
          assert.equal(index.all[0], s1, "替换输入元素不应影响索引内容");
        }),

        t("buildSongIndex：searchText 由 title/artist/creator/folder/难度名换行拼接并小写化", () => {
          const songs = makeLibraryFixture();
          const index = buildSongIndex(songs);
          assert.equal(
            index.searchText.get("alpha/dance"),
            "crimson dance\nkumo\nluna\nalpha/dance\neasy\nstage fright",
            "searchText 应包含全部字段、小写化、换行分隔",
          );
          assert.equal(
            index.searchText.get("epsilon/echo"),
            "echo chamber\nkumo\nluna\nepsilon/echo",
            "无难度的歌曲也应包含基础字段并用换行分隔",
          );
          assert.equal(index.searchText.get("beta/night"), "midnight echo\naster\nrin\nbeta/night\nnormal\nex");
          assert.ok(index.searchText.get("alpha/dance").includes("\n"), "字段之间应以换行分隔");
        }),

        t("querySongs 文本：忽略大小写、trim、多词 AND，可匹配 title/artist/creator/folder/难度名且不跨字段误命中", () => {
          const songs = makeLibraryFixture();
          const [s1, s2, s3, , s5] = songs;
          const index = buildSongIndex(songs);

          assert.deepEqual(idsOf(querySongs(index, { text: "  KUMO \t GLASS  " })), ["gamma/waltz"], "多词 AND + trim + 大小写不敏感 + 跨字段同曲");
          assert.deepEqual(idsOf(querySongs(index, { text: "STAGE FRIGHT" })), ["alpha/dance"], "应能匹配难度名（含空格）");
          assert.deepEqual(idsOf(querySongs(index, { text: "lunatic" })), ["gamma/waltz"], "应能匹配难度名");
          assert.deepEqual(idsOf(querySongs(index, { text: "sora" })), ["gamma/waltz"], "应能匹配 creator");
          assert.deepEqual(idsOf(querySongs(index, { text: "DELTA" })), ["delta/quiet"], "应能匹配 folder");
          assert.deepEqual(idsOf(querySongs(index, { text: "kumo" })), ["alpha/dance", "gamma/waltz", "epsilon/echo"], "应按原顺序返回命中曲目");
          assert.deepEqual(idsOf(querySongs(index, { text: "echo" })), ["beta/night", "epsilon/echo"], "title 与 folder 中的 echo 都应命中");
          assert.deepEqual(idsOf(querySongs(index, { text: "kumo zzzz" })), [], "多词必须全部命中");
          assert.deepEqual(idsOf(querySongs(index, { text: "rainmio" })), [], "换行分隔应避免 title 结尾 + artist 开头拼出假命中");
          assert.deepEqual(idsOf(querySongs(index, { text: "dancekumo" })), [], "换行分隔应避免 title + artist 跨字段假命中");
          assert.deepEqual(idsOf(querySongs(index, { text: "nothing-matches" })), []);

          const allText = querySongs(index, { text: "   " });
          assert.deepEqual(idsOf(allText), idsOf(songs), "全空白文本不应过滤");
          assert.notEqual(allText, index.all, "应返回新数组");
          assert.deepEqual(idsOf(querySongs(index, {})), idsOf(songs), "缺少 text 不应过滤");
          assert.deepEqual(idsOf(querySongs(index, { text: "" })), idsOf(songs), "空串文本不应过滤");

          const kumo = querySongs(index, { text: "kumo" });
          assert.equal(kumo[0], s1, "应返回原曲目对象引用");
          assert.equal(kumo[1], s3);
          assert.equal(kumo[2], s5);
          assert.equal(idsOf(querySongs(index, { text: "echo" }))[0], s2.folder);
          assert.equal(idsOf(querySongs(index, { text: "lunatic" }))[0], s3.folder);
        }),

        t("querySongs keys：仅保留含该键数难度的曲目；0/省略不过滤；未知键为空", () => {
          const songs = makeLibraryFixture();
          const [s1] = songs;
          const index = buildSongIndex(songs);

          assert.deepEqual(idsOf(querySongs(index, { keys: 0 })), idsOf(songs), "keys=0 不按键数过滤");
          assert.deepEqual(idsOf(querySongs(index, {})), idsOf(songs), "省略 keys 不按键数过滤");
          assert.deepEqual(idsOf(querySongs(index, { keys: 4 })), ["alpha/dance", "beta/night"], "任一难度键数匹配即可");
          assert.deepEqual(idsOf(querySongs(index, { keys: 6 })), ["gamma/waltz"]);
          assert.deepEqual(idsOf(querySongs(index, { keys: 7 })), ["alpha/dance"]);
          assert.deepEqual(idsOf(querySongs(index, { keys: 10 })), ["gamma/waltz"]);
          assert.deepEqual(idsOf(querySongs(index, { keys: 99 })), [], "没有该键数难度应返回空");
          assert.equal(querySongs(index, { keys: 4 })[0], s1);
          assert.deepEqual(idsOf(querySongs(index, { keys: 2 })), ["delta/quiet"]);
        }),

        t("querySongs likedOnly：仅 likedOnly=true 时按 liked 的身份键（来源::folder）精确过滤，缺省/空集返回空", () => {
          const songs = makeLibraryFixture();
          const index = buildSongIndex(songs);
          const liked = new Set(["local::alpha/dance", "local::gamma/waltz", "local::not-in-index"]);

          assert.deepEqual(idsOf(querySongs(index, { likedOnly: true, liked })), ["alpha/dance", "gamma/waltz"], "应保留 liked 中存在的 folder 并保持原顺序");
          assert.deepEqual(idsOf(querySongs(index, { likedOnly: true })), [], "likedOnly 但没有 liked 应返回空");
          assert.deepEqual(idsOf(querySongs(index, { likedOnly: true, liked: new Set() })), [], "liked 为空集应返回空");
          assert.deepEqual(idsOf(querySongs(index, { likedOnly: true, liked: new Set(["local::not-in-index"]) })), [], "只含未知身份键应返回空");
          assert.deepEqual(idsOf(querySongs(index, { likedOnly: false, liked })), idsOf(songs), "likedOnly=false 时忽略 liked");
          assert.deepEqual(idsOf(querySongs(index, { liked })), idsOf(songs), "省略 likedOnly 时忽略 liked");
          assert.deepEqual(idsOf(querySongs(index, { likedOnly: true, liked: new Set(["ALPHA/DANCE"]) })), [], "裸 folder 旧记录不能命中已按身份键过滤的查询");
          assert.deepEqual(idsOf(querySongs(index, { likedOnly: true, liked: new Set(["local::ALPHA/DANCE"]) })), [], "身份键里的 folder 匹配应区分大小写（精确）");
          assert.equal(querySongs(index, { likedOnly: true, liked })[0], songs[0], "应返回原曲目引用");
        }),

        t("querySongs 组合过滤：text + keys + likedOnly 同时生效，保持顺序与原引用", () => {
          const songs = makeLibraryFixture();
          const index = buildSongIndex(songs);
          const liked = new Set(["local::alpha/dance", "local::gamma/waltz", "local::delta/quiet", "local::epsilon/echo"]);

          assert.deepEqual(idsOf(querySongs(index, { text: "kumo", keys: 7, likedOnly: true, liked })), ["alpha/dance"]);
          assert.deepEqual(idsOf(querySongs(index, { text: "kumo", keys: 2, likedOnly: true, liked })), [], "text/liked 命中但键数不命中应为空");
          assert.deepEqual(idsOf(querySongs(index, { text: "luna", likedOnly: true, liked })), ["alpha/dance", "gamma/waltz", "epsilon/echo"], "creator=luna 的 alpha/epsilon 与难度名 Lunatic 的 gamma 都在 liked 中");
          assert.deepEqual(idsOf(querySongs(index, { keys: 10, likedOnly: true, liked })), ["gamma/waltz"]);
          assert.deepEqual(idsOf(querySongs(index, { text: "kumo", keys: 7 })), ["alpha/dance"], "不带 likedOnly 时忽略 liked 限制");
          const result = querySongs(index, { text: "kumo", likedOnly: true, liked });
          assert.deepEqual(idsOf(result), ["alpha/dance", "gamma/waltz", "epsilon/echo"]);
          assert.equal(result[0], songs[0]);
          assert.equal(result[1], songs[2]);
          assert.equal(result[2], songs[4]);
          assert.deepEqual(idsOf(querySongs(index, { text: "kumo", keys: 6, likedOnly: true, liked })), ["gamma/waltz"]);
        }),
      ],
    },

    // =====================================================================
    // 5. 排序与选择
    // =====================================================================
    {
      name: "main/library 排序与选择",
      tests: [
        t("曲库新排序：取难度最大值，双向排序缺值置底，并列稳定", () => {
          const rows = [
            { folder: "a", creator: "Z", diffs: [{ bpm: 100, od: 0 }, { bpm: 190, od: 8 }] },
            { folder: "b", creator: "A", diffs: [{ bpm: 160, od: 0 }] },
            { folder: "c", creator: "A", diffs: [{ bpm: null, od: 9 }] },
          ];
          const order = (key, desc) => idsOf(sortSongs(rows, key, undefined, desc));
          rows[0].diffs[0].spanMs = 8000;
          rows[2].diffs[0].spanMs = 0;
          assert.deepEqual(order("spanMs"), ["c", "a", "b"]);
          assert.deepEqual(order("spanMs", true), ["a", "c", "b"]);
          assert.deepEqual(order("creator"), ["b", "c", "a"]);
          assert.deepEqual(order("bpm"), ["b", "a", "c"]);
          assert.deepEqual(order("bpm", true), ["a", "b", "c"]);
          rows[1].diffs[0].peakBpm = 240;
          assert.deepEqual(order("bpm"), ["a", "b", "c"]);
          assert.deepEqual(order("od"), ["b", "a", "c"]);
          assert.deepEqual(order("diffCount", false), ["b", "c", "a"]);
          assert.deepEqual(idsOf(rows), ["a", "b", "c"]);
        }),
        t("sortSongs updated：降序、并列稳定、不修改输入", () => {
          const songs = makeLibraryFixture();
          const original = songs.slice();
          const sorted = sortSongs(songs, "updated");
          assert.deepEqual(idsOf(sorted), ["epsilon/echo", "alpha/dance", "delta/quiet", "gamma/waltz", "beta/night"]);
          assert.equal(sorted[1], original[0], "并列 updated=300 时 alpha 应保持在 delta 之前（稳定）");
          assert.equal(sorted[2], original[3]);
          assert.equal(sorted[0].updated, 400);
          assert.equal(sorted[4].updated, 100);
          assert.notEqual(sorted, songs, "应返回新数组");
          assert.deepEqual(songs, original, "输入数组及顺序不应被修改");
          assert.equal(songs[0], original[0]);
        }),

        t("sortSongs name/artist：按 title/artist 的 localeCompare 升序、并列稳定、不修改输入", () => {
          const songs = makeLibraryFixture();
          const original = songs.slice();
          const expectedByName = songs.slice().sort((a, b) => a.title.localeCompare(b.title));
          const expectedByArtist = songs.slice().sort((a, b) => a.artist.localeCompare(b.artist));
          const byName = sortSongs(songs, "name");
          const byArtist = sortSongs(songs, "artist");
          assert.deepEqual(idsOf(byName), idsOf(expectedByName));
          assert.deepEqual(idsOf(byArtist), idsOf(expectedByArtist));
          assert.deepEqual(byName.map((song) => song.title), byName.map((song) => song.title).slice().sort((a, b) => a.localeCompare(b)));
          for (let i = 1; i < byArtist.length; i += 1) {
            assert.ok(byArtist[i - 1].artist.localeCompare(byArtist[i].artist) <= 0, "artist 应按 localeCompare 升序");
          }
          assert.deepEqual(
            byArtist.filter((song) => song.artist === "Kumo").map((song) => song.folder),
            ["alpha/dance", "gamma/waltz", "epsilon/echo"],
            "同歌手曲目应保持输入相对顺序（稳定）",
          );
          assert.notEqual(byName, songs);
          assert.notEqual(byArtist, songs);
          assert.deepEqual(songs, original, "输入不应被修改");

          const tieA = makeSong("tie/a", "Same Name", "Same Artist", "X", 1, [makeDiff("A", 2)]);
          const tieB = makeSong("tie/b", "Same Name", "Same Artist", "X", 2, [makeDiff("A", 3)]);
          assert.deepEqual(idsOf(sortSongs([tieA, tieB], "name")), ["tie/a", "tie/b"], "相同 title 保持原相对顺序");
          assert.deepEqual(idsOf(sortSongs([tieA, tieB], "artist")), ["tie/a", "tie/b"], "相同 artist 保持原相对顺序");
        }),

        t("sortSongs keys：按每首最大键数降序、并列稳定、空难度为 0、不修改输入", () => {
          const songs = makeLibraryFixture();
          const original = songs.slice();
          const sorted = sortSongs(songs, "keys");
          assert.deepEqual(idsOf(sorted), ["gamma/waltz", "beta/night", "alpha/dance", "delta/quiet", "epsilon/echo"]);
          assert.deepEqual(sorted.map((song) => Math.max(0, ...song.diffs.map((diff) => diff.keys))), [10, 9, 7, 2, 0]);
          assert.notEqual(sorted, songs);
          assert.deepEqual(songs, original, "输入不应被修改");

          const tieA = makeSong("tie/a", "Tie A", "Tie", "X", 1, [makeDiff("A", 5), makeDiff("B", 3)]);
          const tieB = makeSong("tie/b", "Tie B", "Tie", "X", 2, [makeDiff("A", 2), makeDiff("B", 6)]);
          const tieC = makeSong("tie/c", "Tie C", "Tie", "X", 3, [makeDiff("A", 5)]);
          assert.deepEqual(idsOf(sortSongs([tieA, tieB, tieC], "keys")), ["tie/b", "tie/a", "tie/c"], "最大键数并列时保持输入顺序");
          const noDiff = makeSong("tie/none", "No Diff", "Tie", "X", 4, []);
          const withEmpty = [makeSong("tie/small", "Small", "Tie", "X", 5, [makeDiff("A", 1)]), noDiff];
          assert.deepEqual(idsOf(sortSongs(withEmpty, "keys")), ["tie/small", "tie/none"], "空难度最大键数按 0 处理");
        }),

        t("sortSongs：空输入返回新空数组；所有排序键均不返回原数组", () => {
          for (const key of ["updated", "name", "artist", "keys"]) {
            const empty = sortSongs([], key);
            assert.ok(Array.isArray(empty), key + " 应返回数组");
            assert.equal(empty.length, 0, key + " 空输入应返回空数组");
            assert.notEqual(empty, sortSongs([], key), key + " 每次应返回独立的新数组");
            assert.equal(sortSongs([], key).length, 0);
          }
        }),

        t("select：findSongByFolder / getSongsByArtist 直接读索引、未知值安全、未知歌手共享空数组", () => {
          const songs = makeLibraryFixture();
          const [s1, s2, s3, s4, s5] = songs;
          const index = buildSongIndex(songs);
          assert.equal(findSongByFolder(index, "beta/night"), s2);
          assert.equal(findSongByFolder(index, "alpha/dance"), s1);
          assert.equal(findSongByFolder(index, "epsilon/echo"), s5);
          assert.equal(findSongByFolder(index, "missing"), undefined);

          const kumo = getSongsByArtist(index, "Kumo");
          assert.equal(kumo, index.byArtist.get("Kumo"), "应直接返回索引里的分组数组引用");
          assert.deepEqual(kumo, [s1, s3, s5]);
          assert.equal(getSongsByArtist(index, "Aster")[0], s2);
          assert.equal(getSongsByArtist(index, "Mio")[0], s4);

          const unknown = getSongsByArtist(index, "Nobody");
          assert.deepEqual(unknown, []);
          assert.equal(getSongsByArtist(index, "Nobody"), unknown, "未知歌手应复用同一个空数组");
          assert.equal(getSongsByArtist(index, "kumo"), unknown, "artist 应按原始字符串精确匹配");
          assert.equal(unknown.length, 0);
        }),

        t("select：flatDifficulties 按曲目顺序与难度顺序线性摊平，返回原 song/diff 引用", () => {
          const songs = makeLibraryFixture();
          const [s1, s2, s3, s4, s5] = songs;
          const flat = flatDifficulties(songs);
          assert.equal(flat.length, 7, "2+2+2+1+0 个难度");
          assert.deepEqual(
            flat.map(({ song, diff }) => song.folder + ":" + diff.name),
            [
              "alpha/dance:Easy",
              "alpha/dance:Stage Fright",
              "beta/night:Normal",
              "beta/night:EX",
              "gamma/waltz:Hard",
              "gamma/waltz:Lunatic",
              "delta/quiet:Beginner",
            ],
          );
          assert.equal(flat[0].song, s1);
          assert.equal(flat[0].diff, s1.diffs[0]);
          assert.equal(flat[1].diff, s1.diffs[1]);
          assert.equal(flat[2].song, s2);
          assert.equal(flat[2].diff, s2.diffs[0]);
          assert.equal(flat[4].song, s3);
          assert.equal(flat[6].song, s4);
          assert.equal(flat[6].diff, s4.diffs[0]);
          assert.equal(flatDifficulties([]).length, 0);
          assert.equal(flatDifficulties([s5]).length, 0, "无难度曲目不应产生条目");
          assert.notEqual(flatDifficulties([]), flatDifficulties([]), "每次应返回新数组");
        }),
      ],
    },

    // =====================================================================
    // 6. 性能 sanity（宽松阈值，不写脆弱精确时间断言）
    // =====================================================================
    {
      name: "轻量性能 sanity（20000 首 × 3 难度）",
      tests: [
        t("buildSongIndex 一次 + querySongs 100 次混合查询在宽松预算内", () => {
          const songs = makeLargeLibrary();
          const likedSmall = new Set();
          for (let i = 0; i < 200; i += 1) likedSmall.add("local::" + songs[(i * 97) % songs.length].folder);
          const queries = [
            { text: "perf song 001" },
            { text: "extra 0100" },
            { keys: 9 },
            { keys: 4, text: "creator 7" },
            { likedOnly: true, liked: likedSmall },
            { text: "nomatch" },
          ];

          const buildStarted = performance.now();
          const index = buildSongIndex(songs);
          const buildMs = performance.now() - buildStarted;
          assert.equal(index.all.length, LARGE_SONG_COUNT);
          assert.equal(index.byFolder.size, LARGE_SONG_COUNT);
          assert.equal(index.byArtist.size, 400);
          assert.equal(index.searchText.size, LARGE_SONG_COUNT);
          assert.equal(querySongs(index, { keys: 9 }).length, LARGE_SONG_COUNT);
          assert.equal(querySongs(index, { text: "nomatch" }).length, 0);
          assert.equal(querySongs(index, { likedOnly: true, liked: likedSmall }).length, 200);

          const sizes = queries.map((query) => querySongs(index, query).length);
          const fullCycles = Math.floor(100 / queries.length);
          const remainder = 100 % queries.length;
          const expectedTotal = fullCycles * sizes.reduce((sum, size) => sum + size, 0)
            + sizes.slice(0, remainder).reduce((sum, size) => sum + size, 0);
          let observedTotal = 0;
          const queryStarted = performance.now();
          for (let i = 0; i < 100; i += 1) observedTotal += querySongs(index, queries[i % queries.length]).length;
          const queryMs = performance.now() - queryStarted;
          assert.equal(observedTotal, expectedTotal, "重复查询的命中数应稳定");
          assert.ok(observedTotal > 0, "查询应实际返回数据");

          const totalMs = buildMs + queryMs;
          perfNotes.push(
            "大库(20000 首×3 难度)：buildSongIndex×1 " + buildMs.toFixed(1) + "ms，querySongs×100 " + queryMs.toFixed(1)
              + "ms，合计 " + totalMs.toFixed(1) + "ms（预算 " + PERF_BUDGET_MS + "ms）",
          );
          assert.ok(totalMs < PERF_BUDGET_MS, "大库构建+查询耗时 " + totalMs.toFixed(1) + "ms，超过宽松预算 " + PERF_BUDGET_MS + "ms");
        }),

        t("likedOnly 查询耗时不随 liked 集合从 200 → 20000 骤增（宽松相对阈值 + 绝对兜底）", () => {
          const songs = makeLargeLibrary();
          const smallLiked = new Set(songs.slice(0, 200).map((song) => "local::" + song.folder));
          const largeLiked = new Set(songs.map((song) => "local::" + song.folder));
          assert.equal(smallLiked.size, 200);
          assert.equal(largeLiked.size, LARGE_SONG_COUNT);
          const index = buildSongIndex(songs);

          // 预热，避免把 JIT 首次编译算进比较。
          querySongs(index, { likedOnly: true, liked: smallLiked });
          querySongs(index, { likedOnly: true, liked: largeLiked });

          const measure = (liked) => {
            const started = performance.now();
            let count = 0;
            for (let i = 0; i < 100; i += 1) count += querySongs(index, { likedOnly: true, liked }).length;
            return { ms: performance.now() - started, count };
          };
          const smallSamples = [];
          const largeSamples = [];
          // 交替测量并取多轮最小值，降低偶发 GC/调度抖动的影响。
          for (let round = 0; round < 3; round += 1) {
            smallSamples.push(measure(smallLiked));
            largeSamples.push(measure(largeLiked));
          }
          assert.equal(smallSamples.reduce((sum, sample) => sum + sample.count, 0), 3 * 100 * smallLiked.size);
          assert.equal(largeSamples.reduce((sum, sample) => sum + sample.count, 0), 3 * 100 * largeLiked.size);
          const smallBestMs = Math.min(...smallSamples.map((sample) => sample.ms));
          const largeBestMs = Math.min(...largeSamples.map((sample) => sample.ms));
          // 极宽松：只要求大集合不出现数倍以上的异常放大，并保留 300ms 常量余量吸收抖动。
          const relativeLimit = smallBestMs * 6 + 300;
          perfNotes.push(
            "likedOnly×100（3 轮取最优）：liked=200 " + smallBestMs.toFixed(1) + "ms，liked=20000 " + largeBestMs.toFixed(1)
              + "ms（宽松阈值 small×6+300ms=" + relativeLimit.toFixed(1) + "ms）",
          );
          assert.ok(largeBestMs <= relativeLimit, "liked 从 200 增至 20000 后查询明显变慢：" + largeBestMs.toFixed(1) + "ms > " + relativeLimit.toFixed(1) + "ms");
          assert.ok(largeBestMs < PERF_BUDGET_MS, "likedOnly 查询最优耗时 " + largeBestMs.toFixed(1) + "ms 超过预算 " + PERF_BUDGET_MS + "ms");
        }),

        t("select O(1) 索引读取 sanity：20000 首索引上 findSongByFolder/getSongsByArtist 各 100000 次", () => {
          const songs = makeLargeLibrary();
          const index = buildSongIndex(songs);
          let found = 0;
          let members = 0;
          const started = performance.now();
          for (let i = 0; i < 100000; i += 1) {
            const folder = "perf/song-" + String(i % LARGE_SONG_COUNT).padStart(5, "0");
            const song = findSongByFolder(index, folder);
            if (song !== undefined) found += 1;
            const group = getSongsByArtist(index, "Artist " + (i % 400));
            members += group.length;
          }
          const elapsed = performance.now() - started;
          assert.equal(found, 100000, "每次按 folder 查找都应命中");
          assert.equal(members, 100000 * 50, "20000 首 / 400 位歌手，每组应稳定返回 50 首");
          assert.equal(findSongByFolder(index, "missing"), undefined);
          assert.equal(getSongsByArtist(index, "Nobody").length, 0);
          perfNotes.push(
            "select 索引读取（20000 首）：findSongByFolder + getSongsByArtist 各 100000 次 " + elapsed.toFixed(1) + "ms（预算 " + PERF_BUDGET_MS + "ms）",
          );
          assert.ok(elapsed < PERF_BUDGET_MS, "索引读取耗时 " + elapsed.toFixed(1) + "ms 超过宽松预算 " + PERF_BUDGET_MS + "ms");
        }),
      ],
    },
  ];

  // -----------------------------------------------------------------------
  // 执行与汇总
  // -----------------------------------------------------------------------
  let passed = 0;
  const failures = [];
  const started = performance.now();
  for (const suite of suites) {
    let ok = 0;
    for (const test of suite.tests) {
      try {
        await test.fn();
        ok += 1;
        passed += 1;
      } catch (error) {
        failures.push({ suite: suite.name, name: test.name, error });
      }
    }
    const mark = ok === suite.tests.length ? "ok" : "FAIL";
    console.log("[" + mark + "] " + suite.name + "：" + ok + "/" + suite.tests.length);
  }
  const elapsed = performance.now() - started;

  for (const note of perfNotes) console.log("  · " + note);

  if (failures.length > 0) {
    console.error("\n失败 " + failures.length + " 项：");
    for (const failure of failures) {
      console.error("  ✗ " + failure.suite + " / " + failure.name);
      const detail = failure.error instanceof Error ? (failure.error.stack || failure.error.message) : String(failure.error);
      console.error(detail.split("\n").map((line) => "      " + line).join("\n"));
    }
  }
  console.log("\ncheck:core: 通过 " + passed + " 项，失败 " + failures.length + " 项（用时 " + elapsed.toFixed(0) + "ms）");
  return { passed, failed: failures.length };
}

// ---------------------------------------------------------------------------
// 主流程：打包到临时目录 → 导入 → 跑测试 → 清理
// ---------------------------------------------------------------------------
async function main() {
  const tempDir = await mkdtemp(join(tmpdir(), "ciel-core-check-"));
  try {
    await esbuild.build({
      absWorkingDir: root,
      entryPoints: {
        media: join(root, "media", "index.ts"),
        library: join(root, "main", "library", "index.ts"),
      },
      outdir: tempDir,
      bundle: true,
      format: "esm",
      platform: "neutral",
      target: "es2020",
      outExtension: { ".js": ".mjs" },
      logLevel: "silent",
    });
    const mediaMod = await import(pathToFileURL(join(tempDir, "media.mjs")).href);
    const libraryMod = await import(pathToFileURL(join(tempDir, "library.mjs")).href);
    return await runSuites(mediaMod, libraryMod);
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {
      /* 临时目录清理失败不改变测试结果（下次 mkdtemp 会另建目录） */
    });
  }
}

try {
  const result = await main();
  process.exitCode = result.failed > 0 ? 1 : 0;
} catch (error) {
  console.error("[check:core] 打包或加载失败：" + (error instanceof Error ? error.message : String(error)));
  if (error instanceof Error && error.stack) console.error(error.stack);
  process.exitCode = 1;
}
