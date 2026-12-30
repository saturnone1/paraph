<script setup lang="ts">
import {
  ArrowLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FileText,
  Moon,
  RefreshCw,
  Sun,
} from "lucide-vue-next";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import {
  ApiClientError,
  createDoc,
  importMarkdownRevision,
  listDocs,
  type DocRecord,
} from "../api/client";
import { intlLocale, locale, t } from "../i18n";
import { excerptText } from "../utils/doc-excerpt";
import { localizeSystemName } from "../i18n/translate-server";
import { useAuthStore } from "../stores/auth";
import { useOpeningStore } from "../stores/opening";
import { usePaletteStore } from "../stores/palette";
import { useDocSessionStore } from "../stores/session";
import { useTeamsStore } from "../stores/teams";
import {
  buildJournalDraft,
  buildMonthGrid,
  chipTitle,
  groupDocsByDate,
  localDateKeyFromDate,
  parseDateKey,
  shiftDateKey,
  type CalendarDateSource,
  type CalendarDayCell,
  type CalendarDocEntry,
  type CalendarFallbackBasis,
  type CalendarFilterMode,
} from "../utils/calendar";
import { CALENDAR_PAGE_SIZE, loadCalendarDocs, type CalendarLoad } from "../utils/calendar-docs";
import { formatRelativeTime, initialsFor, slotClass } from "../utils/presentation";
import { preloadEditor } from "../utils/preload";
import { teamLabel } from "../utils/teams";
import CommandPaletteTrigger from "./CommandPaletteTrigger.vue";
import NotificationsBell from "./NotificationsBell.vue";

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const session = useDocSessionStore();
const teams = useTeamsStore();
const palette = usePaletteStore();
const opening = useOpeningStore();

const todayKey = ref(localDateKeyFromDate(new Date()));

function queryDate(): string | null {
  const raw = route.query.date;
  return typeof raw === "string" && parseDateKey(raw) ? raw : null;
}

// The month shown always comes from the selected day, so a new journal can never land outside it.
const selectedDateKey = ref(queryDate() ?? todayKey.value);
const viewYear = computed(() => parseDateKey(selectedDateKey.value)!.year);
const viewMonth = computed(() => parseDateKey(selectedDateKey.value)!.month);

const filterMode = ref<CalendarFilterMode>("all");
const fallbackBasis = ref<CalendarFallbackBasis>("created");
const selectedSpace = ref<string>("all");

const gridRef = ref<HTMLElement | null>(null);
const panelHeadRef = ref<HTMLElement | null>(null);
const docs = ref<DocRecord[]>([]);
const total = ref(0);
const incomplete = ref(false);
const loading = ref(true);
const creating = ref(false);
const errorMessage = ref<string | null>(null);
let isMounted = true;
let loadSeq = 0;
let currentLoad: Promise<void> | undefined;
let urlTimer: ReturnType<typeof setTimeout> | undefined;
let clockTimer: ReturnType<typeof setInterval> | undefined;

const weekdays = computed(() => [
  { key: "sun", label: t("calendar.weekdaySun"), weekend: "sun" as const },
  { key: "mon", label: t("calendar.weekdayMon"), weekend: null },
  { key: "tue", label: t("calendar.weekdayTue"), weekend: null },
  { key: "wed", label: t("calendar.weekdayWed"), weekend: null },
  { key: "thu", label: t("calendar.weekdayThu"), weekend: null },
  { key: "fri", label: t("calendar.weekdayFri"), weekend: null },
  { key: "sat", label: t("calendar.weekdaySat"), weekend: "sat" as const },
]);

const monthHeading = computed(() => {
  const date = new Date(viewYear.value, viewMonth.value, 1);
  return new Intl.DateTimeFormat(intlLocale(), {
    year: "numeric",
    month: "long",
  }).format(date);
});

const selectedDateHeading = computed(() => {
  const parsed = parseDateKey(selectedDateKey.value);
  if (!parsed) return selectedDateKey.value;
  const date = new Date(parsed.year, parsed.month, parsed.day);
  return new Intl.DateTimeFormat(intlLocale(), {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date);
});

const selectedShortDate = computed(() => {
  const parsed = parseDateKey(selectedDateKey.value);
  if (!parsed) return selectedDateKey.value;
  const date = new Date(parsed.year, parsed.month, parsed.day);
  return new Intl.DateTimeFormat(intlLocale(), {
    month: "long",
    day: "numeric",
  }).format(date);
});

const activeTeamId = computed(() => {
  if (selectedSpace.value === "all" || selectedSpace.value === "personal") return undefined;
  return teams.mine.find((team) => team.id === selectedSpace.value)?.id;
});

const filteredDocs = computed(() => {
  if (selectedSpace.value === "all") return docs.value;
  if (selectedSpace.value === "personal") return docs.value.filter((doc) => doc.teamId === null);
  return docs.value.filter((doc) => doc.teamId === selectedSpace.value);
});

const docsByDate = computed(() =>
  groupDocsByDate(filteredDocs.value, {
    fallback: fallbackBasis.value,
    filter: filterMode.value,
  }),
);

const monthCells = computed<CalendarDayCell[]>(() =>
  buildMonthGrid(viewYear.value, viewMonth.value, todayKey.value),
);

const monthWeeks = computed<CalendarDayCell[][]>(() => {
  const weeks: CalendarDayCell[][] = [];
  for (let i = 0; i < monthCells.value.length; i += 7) {
    weeks.push(monthCells.value.slice(i, i + 7));
  }
  return weeks;
});

const focusableDateKey = computed(() => {
  if (monthCells.value.some((cell) => cell.dateKey === selectedDateKey.value)) {
    return selectedDateKey.value;
  }
  const todayCell = monthCells.value.find((cell) => cell.inCurrentMonth && cell.isToday);
  if (todayCell) return todayCell.dateKey;
  return monthCells.value.find((cell) => cell.inCurrentMonth)?.dateKey ?? monthCells.value[0]?.dateKey ?? "";
});

const monthStats = computed(() => {
  let docCount = 0;
  let activeDays = 0;
  for (const cell of monthCells.value) {
    if (!cell.inCurrentMonth) continue;
    const entries = docsByDate.value.get(cell.dateKey);
    if (entries && entries.length > 0) {
      activeDays += 1;
      docCount += entries.length;
    }
  }
  return { docs: docCount, days: activeDays };
});

const selectedEntries = computed<CalendarDocEntry[]>(
  () => docsByDate.value.get(selectedDateKey.value) ?? [],
);

function entriesForCell(dateKey: string): CalendarDocEntry[] {
  return docsByDate.value.get(dateKey) ?? [];
}

function sourceLabel(source: CalendarDateSource): string {
  switch (source) {
    case "title": return t("calendar.sourceTitle");
    case "slug": return t("calendar.sourceSlug");
    case "frontmatter": return t("calendar.sourceFrontmatter");
    case "created": return t("calendar.sourceCreated");
    case "updated": return t("calendar.sourceUpdated");
  }
}

function dayAriaLabel(cell: CalendarDayCell): string {
  const count = entriesForCell(cell.dateKey).length;
  const formatted = new Intl.DateTimeFormat(intlLocale(), {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(new Date(cell.year, cell.month, cell.day));
  return count > 0
    ? t("calendar.dayCountAria", { day: String(cell.day), date: formatted, count })
    : t("calendar.dayEmptyAria", { day: String(cell.day), date: formatted });
}

function moveMonth(delta: number): void {
  const next = shiftDateKey(selectedDateKey.value, delta);
  selectedDateKey.value = next.slice(0, 7) === todayKey.value.slice(0, 7) ? todayKey.value : next;
}

function goToToday(): void {
  selectedDateKey.value = todayKey.value;
}

function selectDay(cell: CalendarDayCell): void {
  selectedDateKey.value = cell.dateKey;
  // On narrow screens the panel is below the grid. Bring its heading into view.
  void nextTick(() => panelHeadRef.value?.scrollIntoView({
    block: "nearest",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  }));
}

// Back from a document returns to the day it was opened from.
async function syncUrl(): Promise<void> {
  clearTimeout(urlTimer);
  if (route.name !== "calendar" || queryDate() === selectedDateKey.value) return;
  await router.replace({ query: { ...route.query, date: selectedDateKey.value }, hash: route.hash });
}

watch(selectedDateKey, () => {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(syncUrl, 150);
});
watch(() => route.query.date, () => {
  const date = route.name === "calendar" ? queryDate() : null;
  if (date) selectedDateKey.value = date;
});

function updateToday(): void {
  const next = localDateKeyFromDate(new Date());
  if (next === todayKey.value) return;
  if (selectedDateKey.value === todayKey.value) selectedDateKey.value = next;
  todayKey.value = next;
}

async function moveFocusToDate(target: Date): Promise<void> {
  const nextKey = localDateKeyFromDate(target);
  selectedDateKey.value = nextKey;
  await nextTick();
  gridRef.value?.querySelector<HTMLButtonElement>(`button[data-date="${nextKey}"]`)?.focus();
}

function handleDayKeydown(event: KeyboardEvent, cell: CalendarDayCell): void {
  const current = new Date(cell.year, cell.month, cell.day);
  let target: Date | null = null;
  switch (event.key) {
    case "ArrowLeft":
      target = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 1);
      break;
    case "ArrowRight":
      target = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
      break;
    case "ArrowUp":
      target = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 7);
      break;
    case "ArrowDown":
      target = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 7);
      break;
    case "Home":
      target = new Date(current.getFullYear(), current.getMonth(), current.getDate() - current.getDay());
      break;
    case "End":
      target = new Date(current.getFullYear(), current.getMonth(), current.getDate() + (6 - current.getDay()));
      break;
    case "PageUp":
    case "PageDown": {
      const next = parseDateKey(shiftDateKey(cell.dateKey, event.key === "PageUp" ? -1 : 1))!;
      target = new Date(next.year, next.month, next.day);
      break;
    }
    default:
      return;
  }
  event.preventDefault();
  void moveFocusToDate(target);
}

async function openDocument(slug: string): Promise<void> {
  await syncUrl();
  await router.push({ name: "document", params: { slug } });
}

function findJournal(dateKey: string): DocRecord | undefined {
  const titles = [buildJournalDraft(dateKey, "ko").title, buildJournalDraft(dateKey, "en").title];
  return filteredDocs.value.find((doc) =>
    doc.trashedAt === null && titles.includes(doc.title.trim()) &&
    (!auth.user || doc.ownerId === auth.user.id));
}

function journalLabel(dateKey: string, create: string): string {
  if (creating.value) return t("calendar.creatingJournal");
  return findJournal(dateKey) ? t("calendar.openJournal") : create;
}

async function createJournal(dateKey: string): Promise<string> {
  const draft = buildJournalDraft(dateKey, locale.value);
  const created = await createDoc({
    title: draft.title,
    tags: draft.tags,
    teamId: activeTeamId.value,
  });
  try {
    await importMarkdownRevision(created.id, draft.markdown, "edit");
  } catch {
    // Even if initial template seeding fails, still open the newly created dated journal.
  }
  return created.slug;
}

async function openJournalForDate(dateKey: string): Promise<void> {
  if (creating.value) return;
  creating.value = true;
  errorMessage.value = null;
  try {
    const known = findJournal(dateKey);
    if (known) await openDocument(known.slug);
    else await opening.open(() => findOrCreateJournal(dateKey), "firstEmpty");
  } catch (err) {
    if (isMounted) errorMessage.value = err instanceof Error ? err.message : t("calendar.createFailed");
  } finally {
    if (isMounted) creating.value = false;
  }
}

async function findOrCreateJournal(dateKey: string): Promise<string> {
  // Another tab may have created the journal. New documents are on the first page.
  await currentLoad;
  const recent = await listDocs({ status: "all", limit: CALENDAR_PAGE_SIZE });
  const known = new Map(docs.value.map((doc) => [doc.id, doc]));
  for (const doc of recent.items) known.set(doc.id, doc);
  docs.value = [...known.values()];
  const slug = findJournal(dateKey)?.slug ?? await createJournal(dateKey);
  if (isMounted) await syncUrl();
  return slug;
}

function openJournalForSelectedDate(): Promise<void> {
  return openJournalForDate(selectedDateKey.value);
}

function applyLoad(load: CalendarLoad): void {
  docs.value = load.docs;
  total.value = load.total;
}

function loadAllDocs(): Promise<void> {
  currentLoad = runLoad();
  return currentLoad;
}

async function runLoad(): Promise<void> {
  const seq = ++loadSeq;
  const isCurrent = () => isMounted && seq === loadSeq;
  loading.value = true;
  incomplete.value = false;
  errorMessage.value = null;
  // A refresh keeps showing the previous documents until the new ones are complete.
  const showProgress = docs.value.length === 0;
  try {
    const load = await loadCalendarDocs(
      (offset) => listDocs({ status: "all", limit: CALENDAR_PAGE_SIZE, offset }),
      { isCurrent, onProgress: (partial) => { if (showProgress) applyLoad(partial); } },
    );
    if (!load) return;
    applyLoad(load);
    incomplete.value = !load.complete;
  } catch (err) {
    if (!isCurrent()) return;
    if (err instanceof ApiClientError && err.status === 401) {
      auth.invalidate();
      await router.replace({ name: "login", query: { next: route.fullPath } });
      return;
    }
    incomplete.value = docs.value.length > 0 && docs.value.length < total.value;
    errorMessage.value = err instanceof Error ? err.message : t("calendar.loadFailed");
  } finally {
    if (isCurrent()) loading.value = false;
  }
}

const unregisterPalette = palette.registerActions(() => [
  {
    id: "calendar-new-journal",
    label: `${t("calendar.newJournal")} (${selectedDateKey.value})`,
    icon: FilePlus2,
    leavesPage: true,
    run: openJournalForSelectedDate,
  },
  {
    id: "calendar-today",
    label: t("calendar.today"),
    icon: CalendarDays,
    run: goToToday,
  },
]);

watch(locale, () => {
  document.title = t("calendar.pageTitle");
});

onMounted(() => {
  document.title = t("calendar.pageTitle");
  session.setTheme(session.theme);
  preloadEditor();
  void loadAllDocs();
  clockTimer = setInterval(updateToday, 60_000);
  document.addEventListener("visibilitychange", updateToday);
  if (auth.authenticated && teams.mine.length === 0) {
    void teams.refresh().catch(() => undefined);
  }
});

onBeforeUnmount(() => {
  isMounted = false;
  clearTimeout(urlTimer);
  clearInterval(clockTimer);
  document.removeEventListener("visibilitychange", updateToday);
  unregisterPalette();
});
</script>

<template>
  <div class="paraph-shell calendar-shell">
    <header class="app-header home-header calendar-header">
      <div class="header-left">
        <RouterLink to="/" class="brand-lockup brand-link" aria-label="Paraph">
          <svg width="20" height="20" aria-hidden="true"><use href="#icon-paraph" /></svg>
          <span>Paraph</span>
        </RouterLink>
        <span class="crumb-sep">/</span>
        <span class="home-crumb">{{ t("common.calendar") }}</span>
      </div>

      <div class="header-right">
        <RouterLink to="/" class="btn btn-ghost" data-testid="calendar-back-docs">
          <ArrowLeft :size="14" />
          <span>{{ t("common.documents") }}</span>
        </RouterLink>
        <CommandPaletteTrigger />
        <NotificationsBell v-if="auth.authenticated || auth.devOpenAccess" />
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          data-testid="toggle-theme"
          :aria-label="session.theme === 'light' ? t('theme.switchToDark') : t('theme.switchToLight')"
          :title="session.theme === 'light' ? t('theme.switchToDark') : t('theme.switchToLight')"
          @click="session.toggleTheme()"
        >
          <Moon v-if="session.theme === 'light'" :size="14" />
          <Sun v-else :size="14" />
        </button>
      </div>
    </header>

    <main id="main-content" tabindex="-1" class="home-wrap calendar-wrap">
      <div class="calendar-container">
        <div class="calendar-hero">
          <div class="calendar-hero-title">
            <h1 class="home-title">{{ t("calendar.heading") }}</h1>
            <p class="calendar-subtitle">{{ t("calendar.matchingHint") }}</p>
          </div>
          <div class="calendar-hero-actions">
            <button
              type="button"
              class="btn btn-ghost btn-icon"
              :aria-label="t('common.refresh')"
              :title="t('common.refresh')"
              :disabled="loading"
              @click="loadAllDocs"
            >
              <RefreshCw :size="14" />
            </button>
            <button
              v-if="selectedDateKey !== todayKey"
              type="button"
              class="btn"
              data-testid="calendar-header-today-journal"
              :disabled="creating"
              @click="openJournalForDate(todayKey)"
            >
              <FilePlus2 :size="14" />
              <span>{{ journalLabel(todayKey, t("calendar.todayJournal")) }}</span>
            </button>
          </div>
        </div>

        <div v-if="errorMessage" class="docs-error-banner" role="alert" data-testid="calendar-error">
          <span>{{ errorMessage }}</span>
          <button type="button" class="btn btn-sm" @click="loadAllDocs">{{ t("common.retry") }}</button>
        </div>

        <div v-if="incomplete && !loading" class="docs-error-banner" role="status" data-testid="calendar-incomplete">
          <span>{{ t("calendar.incomplete", { loaded: docs.length, total }) }}</span>
          <button type="button" class="btn btn-sm" @click="loadAllDocs">{{ t("common.retry") }}</button>
        </div>

        <div class="calendar-toolbar">
          <div class="calendar-nav-group">
            <button
              type="button"
              class="btn btn-icon"
              data-testid="calendar-prev-month"
              :aria-label="t('calendar.prevMonth')"
              :title="t('calendar.prevMonth')"
              @click="moveMonth(-1)"
            >
              <ChevronLeft :size="15" />
            </button>
            <h2 class="calendar-month-label" data-testid="calendar-month-label">{{ monthHeading }}</h2>
            <button
              type="button"
              class="btn btn-icon"
              data-testid="calendar-next-month"
              :aria-label="t('calendar.nextMonth')"
              :title="t('calendar.nextMonth')"
              @click="moveMonth(1)"
            >
              <ChevronRight :size="15" />
            </button>
            <button
              type="button"
              class="btn btn-sm"
              data-testid="calendar-today-btn"
              @click="goToToday"
            >
              {{ t("calendar.today") }}
            </button>
            <span class="calendar-month-stats tabular">
              {{ loading && docs.length < total
                ? t("calendar.loadingProgress", { loaded: docs.length, total })
                : t("calendar.monthSummary", { docs: monthStats.docs, days: monthStats.days }) }}
            </span>
          </div>

          <div class="calendar-filter-group">
            <div class="seg-group" role="group" :aria-label="t('calendar.filterAria')">
              <button
                type="button"
                class="seg-btn"
                :class="{ active: filterMode === 'all' }"
                :aria-pressed="filterMode === 'all'"
                data-testid="calendar-filter-all"
                @click="filterMode = 'all'"
              >
                {{ t("calendar.filterAll") }}
              </button>
              <button
                type="button"
                class="seg-btn"
                :class="{ active: filterMode === 'journals' }"
                :aria-pressed="filterMode === 'journals'"
                data-testid="calendar-filter-journals"
                @click="filterMode = 'journals'"
              >
                {{ t("calendar.filterJournals") }}
              </button>
            </div>

            <select
              v-if="filterMode === 'all'"
              v-model="fallbackBasis"
              class="calendar-select"
              :aria-label="t('calendar.fallbackAria')"
              data-testid="calendar-fallback-select"
            >
              <option value="created">{{ t("calendar.fallbackCreated") }}</option>
              <option value="updated">{{ t("calendar.fallbackUpdated") }}</option>
            </select>

            <select
              v-if="teams.mine.length > 0"
              v-model="selectedSpace"
              class="calendar-select"
              :aria-label="t('calendar.spaceAria')"
              data-testid="calendar-space-select"
            >
              <option value="all">{{ t("common.all") }}</option>
              <option value="personal">{{ t("common.personal") }}</option>
              <option v-for="team in teams.mine" :key="team.id" :value="team.id">{{ teamLabel(team, teams.mine) }}</option>
            </select>
          </div>
        </div>

        <div class="calendar-layout">
          <section class="calendar-board" :aria-label="t('calendar.gridAria')" :aria-busy="loading">
            <div ref="gridRef" class="calendar-grid-table" role="grid" :aria-label="monthHeading">
              <div class="calendar-weekdays" role="row">
                <div
                  v-for="weekday in weekdays"
                  :key="weekday.key"
                  class="calendar-weekday"
                  :class="{ 'is-sun': weekday.weekend === 'sun', 'is-sat': weekday.weekend === 'sat' }"
                  role="columnheader"
                >
                  {{ weekday.label }}
                </div>
              </div>

              <div
                v-for="(week, weekIndex) in monthWeeks"
                :key="weekIndex"
                class="calendar-week-row"
                role="row"
              >
                <div
                  v-for="cell in week"
                  :key="cell.dateKey"
                  class="calendar-day-cell"
                  role="gridcell"
                  :aria-selected="cell.dateKey === selectedDateKey"
                >
                  <button
                    type="button"
                    class="calendar-day"
                    :class="{
                      'is-outside': !cell.inCurrentMonth,
                      'is-today': cell.isToday,
                      'is-selected': cell.dateKey === selectedDateKey,
                      'is-sun': cell.weekday === 0,
                      'is-sat': cell.weekday === 6,
                      'has-docs': entriesForCell(cell.dateKey).length > 0,
                    }"
                    :tabindex="cell.dateKey === focusableDateKey ? 0 : -1"
                    :data-date="cell.dateKey"
                    :data-testid="`calendar-day-${cell.dateKey}`"
                    :aria-current="cell.isToday ? 'date' : undefined"
                    @click="selectDay(cell)"
                    @keydown="handleDayKeydown($event, cell)"
                  >
                    <span class="sr-only">{{ dayAriaLabel(cell) }}</span>
                    <span class="calendar-day-head">
                      <span class="calendar-day-num tabular">{{ cell.day }}</span>
                      <span
                        v-if="entriesForCell(cell.dateKey).length > 0"
                        class="calendar-day-count tabular"
                        :class="{ 'is-many': entriesForCell(cell.dateKey).length > 9 }"
                      >
                        <span>{{ entriesForCell(cell.dateKey).length }}</span>
                      </span>
                    </span>

                    <span
                      v-if="entriesForCell(cell.dateKey).length > 0"
                      class="calendar-day-dots"
                      aria-hidden="true"
                    >
                      <span
                        v-for="entry in entriesForCell(cell.dateKey).slice(0, 4)"
                        :key="entry.doc.id"
                        class="calendar-dot"
                        :class="entry.isExplicitJournal ? 'is-journal' : 'is-doc'"
                      />
                    </span>

                    <span
                      v-if="entriesForCell(cell.dateKey).length > 0"
                      class="calendar-day-previews"
                    >
                      <span
                        v-for="entry in entriesForCell(cell.dateKey).slice(0, 2)"
                        :key="entry.doc.id"
                        class="calendar-day-preview"
                        :class="{ 'is-journal': entry.isExplicitJournal }"
                      >
                        {{ chipTitle(entry) }}
                      </span>
                      <span
                        v-if="entriesForCell(cell.dateKey).length > 2"
                        class="calendar-day-more"
                      >
                        {{ t("calendar.moreDocs", { count: entriesForCell(cell.dateKey).length - 2 }) }}
                      </span>
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <footer class="calendar-legend">
              <span class="calendar-legend-item">
                <span class="calendar-dot is-journal" aria-hidden="true" />
                {{ t("calendar.legendJournal") }}
              </span>
              <span class="calendar-legend-item">
                <span class="calendar-dot is-doc" aria-hidden="true" />
                {{ t("calendar.legendDoc") }}
              </span>
            </footer>
          </section>

          <aside
            class="calendar-day-panel"
            :aria-label="t('calendar.dayPanelAria')"
            data-testid="calendar-day-panel"
          >
            <header ref="panelHeadRef" class="calendar-day-panel-head">
              <div>
                <div class="calendar-selected-title-row">
                  <h2 data-testid="calendar-selected-heading">{{ selectedDateHeading }}</h2>
                  <span v-if="selectedDateKey === todayKey" class="badge badge-ok">
                    {{ t("calendar.todayBadge") }}
                  </span>
                </div>
                <div class="calendar-selected-meta tabular">
                  <span>{{ selectedDateKey }}</span>
                  <span v-if="selectedEntries.length > 0">
                    · {{ t("calendar.selectedCount", { count: selectedEntries.length }) }}
                  </span>
                </div>
              </div>
              <button
                v-if="selectedEntries.length > 0"
                type="button"
                class="btn btn-primary btn-sm"
                data-testid="calendar-new-journal-btn"
                :disabled="creating"
                @click="openJournalForSelectedDate"
              >
                <FilePlus2 :size="13" />
                <span>{{ journalLabel(selectedDateKey, t("calendar.newJournal")) }}</span>
              </button>
            </header>

            <p v-if="loading && docs.length === 0" class="calendar-panel-status" role="status">
              {{ t("common.loading") }}
            </p>

            <ul v-else-if="selectedEntries.length > 0" class="calendar-doc-list" data-testid="calendar-doc-list">
              <li v-for="entry in selectedEntries" :key="entry.doc.id">
                <button
                  type="button"
                  class="calendar-doc-card"
                  data-testid="calendar-doc-item"
                  :data-doc-slug="entry.doc.slug"
                  @click="openDocument(entry.doc.slug)"
                >
                  <div class="calendar-doc-card-head">
                    <span class="calendar-doc-card-title">
                      <FileText :size="14" aria-hidden="true" />
                      <span>{{ entry.doc.title }}</span>
                    </span>
                    <span
                      class="calendar-source-badge"
                      :class="{ 'is-journal': entry.isExplicitJournal }"
                      data-testid="calendar-doc-source"
                    >
                      {{ sourceLabel(entry.source) }}
                    </span>
                  </div>
                  <p v-if="entry.doc.excerpt" class="calendar-doc-card-excerpt">
                    {{ excerptText(entry.doc.excerpt) }}
                  </p>
                  <div class="calendar-doc-card-foot">
                    <span class="calendar-doc-owner">
                      <span
                        :class="['avatar', 'avatar-sm', slotClass(entry.doc.ownerColorIndex)]"
                        aria-hidden="true"
                      >
                        {{ initialsFor(entry.doc.ownerName) }}
                      </span>
                      <span>{{ localizeSystemName(entry.doc.ownerName) }}</span>
                    </span>
                    <span v-if="entry.doc.tags.length > 0" class="calendar-doc-tags">
                      #{{ entry.doc.tags.slice(0, 3).join(" #") }}
                    </span>
                    <time class="calendar-doc-time tabular" :datetime="entry.doc.updatedAt">
                      {{ formatRelativeTime(entry.doc.updatedAt) }}
                    </time>
                  </div>
                </button>
              </li>
            </ul>

            <div v-else class="calendar-empty-day" data-testid="calendar-empty-day">
              <CalendarDays :size="24" aria-hidden="true" />
              <p class="calendar-empty-title">{{ t("calendar.emptyDayTitle") }}</p>
              <p class="calendar-empty-hint">{{ t("calendar.emptyDayHint") }}</p>
              <button
                type="button"
                class="btn btn-primary"
                data-testid="calendar-empty-new-journal-btn"
                :disabled="creating"
                @click="openJournalForSelectedDate"
              >
                <FilePlus2 :size="14" />
                <span>{{ journalLabel(selectedDateKey, t("calendar.newJournalForDate", { date: selectedShortDate })) }}</span>
              </button>
            </div>
          </aside>
        </div>
      </div>
    </main>
  </div>
</template>
