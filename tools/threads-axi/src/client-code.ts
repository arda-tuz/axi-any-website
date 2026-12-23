/**
 * Threads' own client code. It names every GraphQL operation in a module of its own: the id of the stored document and the
 * client switches it takes as variables. Threads gives an operation a new id when it rebuilds it, so the
 * ones this tool uses are kept in a generated table (`src/operation-table.ts`, `npm run ids`), and `threads-axi discover`
 * compares the live code with it.
 */
export interface OperationEntry {
  id: string;
  kind: "query" | "mutation" | "subscription";
  /** Short names of the client switches among its variables (see `switchName`). */
  switches: string[];
}

export const switchName = (short: string): string => `__relay_internal__pv__Barcelona${short}relayprovider`;

/** The switches that are on in the page of a signed-in person on a desktop; every other one is off. */
export const SWITCHED_ON = new Set(
  `
  ActivityFeedBlockHideReply ActivityFeedOverflow GenAIRepliesEnabled HasActivityFeedMessageButton HasCommunities
  HasCommunitiesOrLoggedOut HasCommunityBobbleheads HasCommunityChampionCard HasCommunityEntityCard
  HasCommunityFounderCard HasCustomLikesConsumption HasDearAlgoConsumption HasGameScoreShare HasGhostPostProduction
  HasInboxLiveChatCreation HasKeyboardShortcuts HasLiveChatCreationWithoutCommunity HasLiveChatsInboxTab
  HasMWRConsumption HasMembersOnlyReplyConsumption HasMessaging HasPermalinkIndentation HasPodcastTranscriptConsumption
  HasPodcastV2Consumption HasPodcastV2Production HasPrivateRepliesDeprecation HasProfileInlineGhostPosts
  HasProfileUpdatePost HasPublicViewCountCard HasPublicViewCountShareCard HasRankedLists HasScorecardCommunity
  HasScorecardReminder HasSpoilersDwell HasSportTeamAllegianceCard HasThreadsFriendsApplication HasViewerReplied
  IsDesktop IsFediverseFeedEnabled IsLiveChatProfileCardEnabled IsLoggedIn IsLoggedOutShareTestEnabled
  IsMicgThreadOffProxyEnabled IsSettings2PrivacyMigrationEnabled IsShareOptionRankingEnabled LiveChatHasHostingTips
  MessagesHasLiveChatMessaging MessagesHasLiveChatQnA MessagesShouldIncludeNotificationSender MessagingHasMetaAIBot
  OptionalCookiesEnabled QuotedPostParentCaptionEnabled ShouldFetchPostAuthorFullName ShouldShowFediverseLists
  ShouldShowFediverseM075Features ShouldShowFediverseM1Features
`.trim().split(/\s+/),
);

/** The pages whose program files together name every operation of the site. A folder or feed that does not exist loads the same files. */
export const PAGES = ["/", "/messages/", "/search?q=threads&serp_type=default", "/activity", "/@threads", "/@threads/replies", "/@threads/media", "/@threads/reposts", "/saved/",
  // The number of no folder: the page still loads the program of a folder.
  "/saved/folder/1/", "/custom_feed/1/", "/settings/privacy", "/insights/", "/liked/", "/drafts/", "/archive/"];

const SCRIPT = /https:\/\/static\.cdninstagram\.com\/rsrc\.php\/[^"'\\ <>)?]+\.js/g;
/** The program files a page loads, as paths below `/rsrc.php/`. */
export const scriptsOf = (html: string): string[] => [...new Set([...html.replaceAll("\\/", "/").matchAll(SCRIPT)].map(([url]) => url.slice(url.indexOf("/rsrc.php/") + 10)))];

const ID = /__d\("(\w+?)_threads(?:RelayOperation)",\[\],\(function\([^)]*\)\{\w+\.exports="(\d+)"/g;
const PARAMS = /params:\{(?:cacheID:"\w+",)?id:(?:n\("\w+?_threadsRelayOperation"\)|"(\d+)"),metadata:.*?name:"(\w+)",operationKind:"(\w+)",text:null(?:,providedVariables:\{([^}]*)\})?/g;

export function operationsIn(script: string): Record<string, Partial<OperationEntry>> {
  const found: Record<string, Partial<OperationEntry>> = {};
  for (const [, name, id] of script.matchAll(ID)) found[name as string] = { id: id as string };
  for (const [, id, name, kind, provided] of script.matchAll(PARAMS)) {
    const switches = [...(provided ?? "").matchAll(/__relay_internal__pv__Barcelona(\w+?)relayprovider/g)].map(([, one]) => one as string).sort();
    found[name as string] = { ...found[name as string], ...(id ? { id } : {}), kind: kind as OperationEntry["kind"], switches };
  }
  return found;
}

/** Every operation the given pages' program files name. Nothing is kept twice: the pages share most of their files. */
export async function crawl(page: (path: string) => Promise<string>, script: (path: string) => Promise<string>, pages = PAGES, parallel = 12): Promise<{ operations: Record<string, OperationEntry>; files: number }> {
  const files = new Set((await Promise.all(pages.map(page))).flatMap(scriptsOf));
  const operations: Record<string, Partial<OperationEntry>> = {};
  const todo = [...files];
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (let file = todo.pop(); file; file = todo.pop()) for (const [name, entry] of Object.entries(operationsIn(await script(file)))) operations[name] = { ...operations[name], ...entry };
    }),
  );
  const whole = Object.entries(operations).filter((one): one is [string, OperationEntry] => Boolean(one[1].id && one[1].kind));
  return { operations: Object.fromEntries(whole), files: files.size };
}

const SAVE_FOLDER =
  "HasAMAConsumption HasAdditionalLikeCount HasCommunities HasCommunityChampionCard HasCommunityEntityCard " +
  "HasCommunityFounderCard HasCommunityHovercards HasCommunityIntroCard HasCommunityTopContributors " +
  "HasCustomLikesConsumption HasDearAlgoConsumption HasDearAlgoWebProduction HasEventBadge HasGameScoreShare " +
  "HasGhostPostEmojiActivation HasGhostPostProduction HasInlineReplyComposer HasInsightsMetricShareCard " +
  "HasKeyboardShortcuts HasLiveChatCardRedesign HasLocalPopularInLabel HasLocalTrendLabelInFeed HasMWRConsumption " +
  "HasMembersOnlyReplyConsumption HasMessaging HasMetaAiContentAttachments HasMiddlemistConsumption " +
  "HasMiddlemistCreation HasNativeIGVideos HasNewsletterLinkPreview HasPodcastTranscriptConsumption " +
  "HasPodcastV2Consumption HasPrivateRepliesDeprecation HasProfileUpdatePost HasPublicViewCountCard " +
  "HasPublicViewCountShareCard HasRankedLists HasReactionsConsumption HasReactionsUFI HasReactionsWebRollout " +
  "HasScorecardCommunity HasScorecardReminder HasSpoilersDwell HasSportTeamAllegianceCard HasStitchedAttachment " +
  "HasThreadsFriendsApplication HasTopLevelSaveButton HasUFINotInterested HasUnseenReplies HasViewerReplied " +
  "HasWebFavicons IsCrawler IsDesktop IsInternalUser IsLoggedIn IsLoggedOutShareTestEnabled IsSearchDiscoveryEnabled " +
  "MessagesHasLiveChatMessaging MessagingHasMetaAIBot OptionalCookiesEnabled QuotedPostParentCaptionEnabled " +
  "ShouldFetchPostAuthorFullName ShouldShowFediverseM075Features";

/**
 * Operations whose file no page names: the page loads it when a dialog opens, through a loader that takes no other request.
 * The ids are read from the page by hand.
 */
export const LAZY: Record<string, OperationEntry> = {
  useBarcelonaDeletePostWWWMutation: { id: "28942555515373321", kind: "mutation", switches: [] },
  // The window "Post options" of an own post, and "Edit feeds" of Home.
  useBarcelonaSetPostReplyControlMutation: { id: "29380679544898910", kind: "mutation", switches: [] },
  BarcelonaEditFeedsDialogMutation: { id: "40145175645097989", kind: "mutation", switches: [] },
  // Loaded when somebody scrolls down in the window of those a person follows.
  BarcelonaFriendshipsFollowingTabRefetchableQuery: { id: "29816567987948046", kind: "query", switches: ["IsCrawler", "IsInternalUser", "IsLoggedIn", "ShouldShowFediverseLists"] },
  // Only on the page of a folder that exists.
  BarcelonaSaveFolderPageRefetchableQuery: { id: "29527413293606776", kind: "query", switches: SAVE_FOLDER.split(" ") },
};
