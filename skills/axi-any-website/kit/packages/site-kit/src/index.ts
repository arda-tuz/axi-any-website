/**
 * axi-site-kit: what every website AXI shares. A site CLI imports from here, declares its site,
 * its operations and its commands, and gets the rest: strict flags and generated help, the error
 * taxonomy, state and session, one HTTP client, contract checks, the snapshot vocabulary, the
 * write sequence, and the commands `auth`, `config`, `api`, `coverage`, `doctor`, `discover`, `setup` and `update`.
 */
export { flagUse, fullUsage, cursorFlags, cursorPaging, GLOBAL_FLAGS, DRY_RUN_FLAG, flagBool, flagInt, flagList, flagString, helpFor, paging, pagingFlags, parseArgs, usageLine } from "./args.ts";
export type { CommandKind, CommandSpec, FlagSpec, FlagType, FlagValue, Parsed, PositionalSpec } from "./args.ts";
export { builtins, fullRegistry, runCli, topLevelHelp, type CliOptions } from "./cli.ts";
export { groupHelp, isGroup, leafCommands, runCommand, runGroup } from "./command.ts";
export type { Command, Entry, Group, LeafCommand, Output, Registry } from "./command.ts";
export type { Act } from "./recipe.ts";
export { framesFor, lookDir, sheets, spoken, subtitles, words, type Line, type Sheet, type Shot, type Words } from "./look.ts";
export { noteRows, place } from "./trail.ts";
export { defineHandOver, handOver, type HandOver, type HandOverDefinition, type Preparation } from "./hand-over.ts";
export { addedKeys, checkRequires, conforms, expectRequires, expectShape, isMapShape, mergeShapes, normalizeShape, reportDrift, shapeOf } from "./contract.ts";
export type { DriftDetail, Shape, Violation } from "./contract.ts";
export { absorbSetCookies, cookieHeader, detectFormat, domainMatches, parseCookieHeader, parseImport, parseJsonSession, parseNetscape } from "./cookies.ts";
export { download, downloadAll } from "./download.ts";
export type { DownloadItem, DownloadOptions, DownloadResult, DownloadRow, ManifestEntry } from "./download.ts";
export { errorTable, exitCodeFor, fail, GENERIC_CODES, ImpossibleOutput, isAxiError, KitError, retryHint, usage } from "./errors.ts";
export type { ErrorCode, ErrorExtra, GenericCode } from "./errors.ts";
export { formatBytes, safeDirname, safeFilename, splitExt, uniqueNames } from "./files.ts";
export { defineApi, fillPath, form, graphql, isAuthRequired, isLoopback, multipart, page, pageData, persisted, resolveOrigin, rest, rpc, SiteClient, upload } from "./http.ts";
export type { Api, BodyKind, CallInput, ClientOptions, Discriminator, Method, Operation, PlannedRequest, ResponseView, UploadFile } from "./http.ts";
export { at, dict, dicts, isDict, list, mapLimit, num, oneLine, str, strings, type Dict } from "./json.ts";
export { KIT_VERSION } from "./kit-version.ts";
export { guessing } from "./guess.ts";
export { pageFlags, pagePaging, sealCursor, unsealCursor, walkNotes, walkPages, type PageWalk, type Walked } from "./pages.ts";
export { readSpot, type PageLocator, type PageSpot } from "./page-data.ts";
export { isInteractive, promptHidden, promptVisible, readStdinText, type LoginIO, type LoginResult } from "./prompt.ts";
export { decodeEntities, htmlText, markdownPieces, markdownText, parseHtml, type HtmlElement, type HtmlNode, type MarkdownPiece, type TextOptions } from "./rich-text.ts";
export { defineSite, driftHelp, loginHelp } from "./site.ts";
export type { HostSpec, Probe, Site, SiteDefinition, SiteHooks, TokenSpec } from "./site.ts";
export { asOf, changed, count, cursorView, diffState, empty, fullHint, head, listView, moves, opens, pickFields, plural, preview, showing, showingFrom, truncate, view } from "./snapshot.ts";
export type { Action, Change, CursorView, ListView, State, Surroundings, Truncated } from "./snapshot.ts";
export { cachePath, concurrency, deleteSession, driftDir, listDriftReports, projectRoot, readJson, readSession, readSettings, savedDefault, saveDefault, stateDir, tilde, withLock, writeJsonAtomic, writeSession, writeSettings } from "./state.ts";
export type { SavedDefault, Session, Settings, StoredToken } from "./state.ts";
export { diffSurface, EMPTY_SURFACE, readBaseline, writeBaseline } from "./surface.ts";
export type { Baseline, BaselineOperation, Surface, SurfaceDiff } from "./surface.ts";
export { defineGroupSkill, defineSkills, type GroupSkill, type SkillDefinition, type SkillProject } from "./tooling/project.ts";
export { setWith, target, type Target } from "./target.ts";
export { defineWrite, DIFF_FLAG, SETTLE_MS, type WriteDefinition, type WritePlan, type WriteStep } from "./write.ts";
