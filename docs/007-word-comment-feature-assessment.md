# Microsoft Word comment features and Markdown/VS Code mapping

## Status and purpose

This is a feature assessment, not a claim that Word-style comments are
implemented by this extension. It synthesizes the Microsoft support articles
[Insert, delete, or change a comment](https://support.microsoft.com/en-us/word/insert-delete-or-change-a-comment)
and [Using Modern comments in Word](https://support.microsoft.com/en-us/word/using-modern-comments-in-word),
which were supplied for this task and reviewed on 2026-12-15.

The result is a mapping for a Markdown extension whose established scope is a
focused, same-branch Git-history preview: navigation, rendered Markdown, and
commit-message content only. The repository documentation repeatedly excludes
GitHub comment, local-commit, and below-Markdown UI from that preview; see the
[project overview](001-project-overview.md), [implementation plan](003-implementation-plan.md),
and [same-branch inline comparison](006-inline-comparison.md).

## Source scope and limitations

The first article describes inserting text comments at selected text or an
insertion point, replying, and deleting individual or all comments in Word for
Mac. The second article describes Modern comments in Microsoft 365, Microsoft
365 for Mac, and Word for the web.

Confirmed by those pages:

- Word comments can be anchored to selected text or an insertion point.
- Modern comments add drafting and an explicit **Post comment** action.
- Comments appear in Contextual or List view.
- Active and resolved threads are distinguishable.
- Threads can be edited, deleted, resolved, and reopened.
- A comment thread can expose a copy-link action.
- Enterprise cloud-document users can use `@mention` and task assignment.
- Modern comments support a limited rich-text set, including font/highlight colors,
  and images on Windows.
- Some objects and advanced proofing features are unsupported in comment cards.
- The user can revert to the classic comments experience temporarily on Windows
  and Mac.
- Older Word comment models can see comments created by Modern comments.

The supplied pages do not establish Word printing or exporting behavior,
reactions, a "resolve-by" identity or metadata model, or notification delivery
details beyond `@mention` notification. Such items are identified below as not
documented rather than inferred.

## Assessment method

The five assessment labels mean:

| Label | Meaning |
| --- | --- |
| **Supported** | A Markdown or VS Code-native implementation can represent the capability consistently without a format-specific bridge. |
| **Partial** | A usable approximation is possible, but it needs a sidecar, extension-owned UI, or clearly documented format limits. |
| **Not feasible** | The Markdown source or common Markdown export model cannot preserve the required semantics reliably. |
| **Word-only** | The feature belongs to Word or Microsoft 365 collaboration and has no equivalent extension API or behavior in scope. |
| **No mapping** | The supplied Word sources do not document the feature, or Markdown/VS Code has no direct counterpart to catalog. |

"Supported" in this document describes a design possibility, not existing
implementation, unless the repository's implementation-status wording in the
current documents states otherwise.

## Feature matrix

| Word feature | Assessment | Practical Markdown/VS Code implementation notes |
| --- | --- | --- |
| Create a comment on selected text | **Partial** | Store a comment record with an immutable document identity, quoted text, start/end offsets or line/range keys, author, timestamp, and status. VS Code editor selections can open a comment entry form. Markdown itself has no standard selected-text comment semantics. |
| Create a comment at an insertion point | **Partial** | Store a position anchor with a line/offset and enough neighbor context to detect drift. In VS Code, position the draft at the cursor. After edits, mark the anchor approximate or unanchored instead of silently changing it. |
| Post/draft a comment | **Partial** | An extension-owned webview or panel can maintain an unpublished draft and require an explicit post action. Persist drafts separately if they must survive restarts. Markdown source cannot distinguish a private draft from content. VS Code settings and workspace state are not portable comment data. |
| Edit a comment | **Partial** | Use an extension-owned model and editor. In Markdown, restrict editing to the comment-author workflow only if there is a real author identity. Otherwise use an editable sidecar or panel record and document that it is not portable Markdown metadata. |
| Delete one comment or reply | **Partial** | Remove the matching record and refresh anchors. A Markdown convention could use HTML-like markers, but deleting markers can leave quoted text and line mappings inconsistent; a sidecar provides a cleaner lifecycle. |
| Delete all comments | **Partial** | Add an explicit command that deletes all extension-owned comment records. Do not delete conventional Markdown HTML comments, review text, or provider comments unless the user clearly opts in. |
| Copy a link to a comment thread | **No mapping** | A Word copy-link action depends on a cloud document identity and provider URL. A Markdown extension could copy a local VS Code URI or generate a document/commit-qualified deep link, but neither would be a portable Word comment link. |
| Reply and thread replies | **Partial** | Store `threadId`, `inReplyToId`, author, and timestamp; render nested or chronological replies in a panel. Markdown has no standard thread model and plain blockquotes could be mistaken for visible user quotes. |
| Resolve a comment thread | **Partial** | Store a resolved status plus resolved-by/time metadata only if the extension defines and persists that data. Hide resolved threads in an active-view UI and expose a resolved filter or section. |
| Reopen a resolved thread | **Partial** | Update status to active and return it to active/context views. Reopening must not restore an already edited or deleted anchor. |
| Resolve-by/identity attribution | **No mapping** | The supplied pages do not document a resolve-by field or actor model. Do not infer Word behavior. A future Markdown sidecar could define it, but this would be extension-specific and not portable. |
| @mentions | **Partial** | Plain `@name` text is renderable in Markdown, and VS Code can offer autocomplete. It cannot create Word/Microsoft 365 notifications or enterprise task routing. Persist structured mention IDs only if a provider and privacy policy support them. |
| Mention notifications | **Word-only** | The article states that Word notifies an `@mentioned` person in enterprise cloud documents. Markdown/VS Code has no built-in Microsoft 365 notification contract; notifications would require a separately defined authenticated provider. |
| Assign a comment as a task | **No mapping** | Assignment is an enterprise Microsoft 365 behavior described for `@mention` plus **Assign to**. Markdown cannot represent its authorization, assignee identity, task lifecycle, or notification semantics without a provider-specific integration. |
| Reactions | **No mapping** | Reactions are not documented on the supplied pages and should not be assumed to be an existing Word comments feature. Any future feature needs separate source evidence and a provider model. |
| Contextual comment view | **Partial** | Render active thread cards beside the selected source range in a webview or dedicated panel. VS Code must provide anchor-hover, gutter decoration, and scroll-to-source behavior. Stale or ambiguous anchors require explicit labels. |
| List view | **Supported** | A VS Code panel/tree can list all comments independently of document position. Include author, status, excerpt, reply count, and source location. Selection navigates to the source. |
| Switch Contextual/List view | **Partial** | Add explicit view modes in the extension UI. The states need not alter the Markdown source. Contextual mode should hide resolved threads if that matches the chosen policy. |
| Active/resolved filtering | **Partial** | Filter extension-owned comment records by status. A Markdown sidecar or provider adapter must preserve status; plain Markdown text cannot guarantee this. |
| Next/Previous comment navigation | **Partial** | VS Code commands can walk source-ordered comment records and reveal the anchor. Keep navigation deterministic around missing or approximate anchors and document it in the UI. |
| Select a comment and highlight its anchor | **Partial** | On selection, highlight the source range or insertion point and scroll it into view. VS Code supports decorations and reveal operations, but no stable highlight survives arbitrary edits. |
| Hover/select card to emphasize Word anchor | **Partial** | VS Code can link gutter decoration, hover, selected-panel item, and source highlight. This is extension-owned UI rather than standard Markdown behavior. |
| Anchor highlight/right-border comment icon | **Partial** | Use a VS Code gutter icon or decoration. The icon is presentation metadata and is not portable without an extension. |
| Go to comment from anchor | **Supported** | VS Code can navigate from an anchored selection or gutter item to the corresponding comment panel entry. The relationship must be validated after source edits. |
| Comment formatting | **Partial** | Markdown supports bold, italic, strikethrough, links, lists, and code; underline and custom highlighting require HTML or renderer-specific extensions. Font/highlight colors need extension-owned rendering or an explicit HTML/CSS convention. Store plain text or sanitized Markdown and define the supported subset rather than assuming Word rich-text round-trip. |
| Font size/style/paragraph settings | **Not feasible** | These are Word presentation properties, not portable Markdown semantics. VS Code comment UI can provide a fixed theme and font scale, but that is not comment formatting. |
| Images in comments | **Partial** | Markdown comment text can reference a local or remote image, but portability, privacy, packaging, and untrusted-resource behavior require controls. Treat provider/sidecar image IDs as nonportable. |
| Icons, tables, equations, shapes, fields, and embedded objects | **Not feasible** | Markdown may render subset equivalents (for example LaTex through an enabled extension), but Word comment-card support is model-specific and is not guaranteed in Markdown or VS Code. Do not promise round-trip fidelity. |
| Spell checking/proofing in comment cards | **Partial** | VS Code can offer spelling or extension-provided proofing in a text editor. Advanced grammar and Word-specific proofing are provider/extension-specific. |
| AutoCorrect/AutoText/Quick Parts | **Word-only** | Word Modern comments have Word-specific input behavior. VS Code may offer separate snippets or editor text transformations, but they are not equivalent comment features. |
| One-draft-at-a-time behavior | **No mapping** | VS Code could implement one active draft, but Markdown itself has no draft state. This is an implementation policy choice, not an inherent format requirement. |
| "Another comment is in progress" | **Partial** | An extension can use a selected draft state and message in a VS Code panel. It may also deliberately permit multiple drafts; Word's one-draft limit is not a Markdown constraint. |
| Editing only one's own comment | **Partial** | Enforce ownership only with a real author identity and authenticated provider. Local sidecar comments may rely on a local profile, but that is not the same as Microsoft 365 permissions. |
| Classic versus Modern comment compatibility | **No mapping** | Markdown/VS Code does not implement Word classic or Modern comment storage. Migration or round-trip can only be implemented through a specific Word/provider format and needs validation. |
| Temporary fallback to classic comments | **Word-only** | This is a Word application setting and is unavailable to Markdown/VS Code. |
| Comments in tracked-changes reviewing pane | **No mapping** | VS Code diff views and Git diffs can show revision changes, but they do not implement Word's commenting/tracked-change object model or reviewing pane. |
| Balloons or dotted connectors | **Not feasible** | Word-specific margin presentation is not part of Markdown. VS Code decorations and panels can replace it, but there is no reliable dotted-line or balloon anchor format in Markdown. |
| Print comments or export comments | **No mapping** | The supplied pages do not document Word print/export behavior. Markdown printing or export is renderer-specific and would need an explicit policy; sidecar comments should not be printed accidentally or omitted silently. |
| PDF, DOCX, or Office round-trip | **Not feasible** | Markdown has no standard Word comment object model. A DOCX exporter could invent or map comment records to Word comments, but it would require a stable format bridge, identity/position strategy, and round-trip tests. |
| Permissions and access control | **Word-only** | Word cloud permissions are supplied by Microsoft 365/SharePoint. Markdown files inherit repository/workspace permissions; VS Code cannot recreate Word comment permissions without an integration. |
| Shared-document co-authoring | **Partial** | VS Code Live Share or another collaborative provider can exchange editor state, but it does not automatically implement Word comment records, ownership, resolve states, or notifications. |
| Cross-Office-platform alignment | **Not feasible** | The supplied page says comments align across Word platforms and Office apps. Markdown/VS Code can define an extension format, but alignment with Excel/PowerPoint has no standard Markdown mapping. |
| Comments in older Word versions | **Word-only** | Word-to-Word compatibility is controlled by Word and the `.docx` object model. Markdown conversion cannot guarantee that an external Word version preserves all Modern-comment metadata. |

## Implementation disposition

This is the implementation decision for the current repository scope:

### Implement in this MVP

- Local extension-owned comment storage in a private, explicit sidecar model.
- Source-range and insertion-point anchors with `anchored`, `approximate`, and
  `unanchored` states.
- Draft/post lifecycle with an explicit local author profile.
- Reply, edit, delete, resolve, and reopen operations.
- List view, active/resolved filtering, next/previous navigation, source
  highlighting, gutter decoration, and go-to-comment behavior.
- A separate Contextual/List view policy.
- The safe Markdown-text formatting subset.

These features are ordered below, one feature per phase. The planned sequence
starts with the simplest storage and read/navigation behaviors, then proceeds
through creation and mutation workflows.

### Wait for a later decision

- Copyable comment links; requires a document/commit identity policy.
- `@mentions`, notifications, and assignment; requires an authenticated
  provider and privacy policy.
- Images and richer formatting; requires resource and sanitizer policy.
- Shared-document co-authoring and provider-hosted comment storage.
- Spell checking and proofing; useful after the comment editor exists.
- Markdown/DOCX/printing/export behavior; requires a format and inclusion policy.
- Permissions, provider identity, and resolve-by attribution.

### Skip for now

- Word-only reactions, classic/Modern compatibility, temporary classic fallback,
  tracked-changes reviewing-pane objects, Word permissions, cross-Office
  alignment, and older-Word compatibility.
- Font size/style/paragraph settings and icons, tables, equations, shapes,
  fields, or embedded objects because they cannot be represented reliably.
- Word balloons, dotted connectors, and presentation-specific round-trip.
- Reactions and resolve-by behavior because the supplied sources do not establish
  a documented model.

## Format and model constraints

### What Markdown or VS Code can represent

Markdown is suitable for comment text when the text is intentionally visible or
stored in a portable convention. VS Code can provide a durable UI for:

- source-range and insertion-point selection;
- draft, reply, resolve, and reopen workflows;
- contextual cards and a list panel;
- next/previous navigation;
- filters and status labels;
- source highlighting and gutter icons;
- sanitized text and a limited Markdown formatting subset;
- local or provider-specific collaboration surfaces.

Any implementation should use an explicit, documented storage model. Suitable
models include a private sidecar file, a VS Code state database, or a
provider-specific comment API. The repository's source preview must not silently
invent comment metadata or present provider comments as a standard Markdown
feature.

### What Markdown cannot preserve

Markdown source has no universal representation for:

- thread ownership and stable identity;
- Word/Office author identities;
- resolution actor and resolution time;
- `@mention` recipient identity and notification state;
- task assignment and task lifecycle;
- Word comment anchor internals;
- reactions;
- Word balloons, dotted connectors, or reviewing-pane objects;
- print/export policy;
- Word permissions and co-authoring behavior;
- round-trip guarantees across Word versions.

HTML comments are not a complete solution. They are easy to export as
invisible text, but they can be erased or altered by parsers and editors, do
not provide stable thread semantics, and may not carry image or rich-object
models safely.

Plain inline markers are also unsafe for accurate anchoring. An offset may be
stable only until text changes, and repeated text or structural edits make
anchoring ambiguous. A source quote may be useful context, but it must not be
presented as proof of a still-current anchor.

## Recommended implementation policy

1. Keep comment UI outside the established same-branch Git-history preview
   unless a separate product decision explicitly adds it. Do not reintroduce
   comment data into the three-region preview.
2. If comment support is added, prefer an explicit extension-owned sidecar or
   provider adapter over HTML-comment syntax embedded in Markdown.
3. Store the complete comment identity and thread status; never infer identity
   from Git author names or Word-style display text.
4. Represent source locations as a range plus quoted context and a
   recalculation state. After edits, return `anchored`, `approximate`, or
   `unanchored`, using the repository's existing comment-anchor vocabulary
   when useful.
5. Define the supported comment formatting subset before implementation.
   Markdown text is safer than trying to reproduce Word font properties.
6. Make resolved and draft states visible in UI and explicit in storage.
7. Treat external posting, mention notifications, task assignment, permissions,
   print/export, and Office round-trip as separate integration decisions.
8. Fail closed for uncertain provider writes and stale anchors; preserve source
   text and disclose when a comment cannot be mapped.

## Open questions

- Should comment storage be in-repository, workspace-local, or provider-hosted?
- Is the MVP read-only, locally editable, or capable of provider writes?
- What stable anchor survives ordinary Markdown edits without relying on exact
  offsets?
- Which author identity model will distinguish local comments, GitHub comments,
  and Microsoft 365 comments?
- How should resolved, reopened, and deleted threads appear in Git diffs?
- Which formatting subset is exported and printed?
- Which Markdown exporters are supported, and must comments be included,
  excluded, or user-selected?
- Does a comment belong to a commit, working document, or both?
- Should Contextual and List view be two panels or two filters of one panel?
- If Word interoperability is considered, which Word format, platform, and
  round-trip tests are required?

## Acceptance criteria

- The feature matrix distinguishes supported, partial, infeasible, Word-only,
  and unmapped behavior.
- No document claim invents a Word reaction, resolve-by, printing, export,
  permission, or notification behavior that the supplied articles do not
  establish.
- Any proposed comment UI does not silently add comment, draft, or commit
  controls to the established preview screen.
- A source comment can be identified as anchored, approximate, or unanchored
  after edits.
- Resolved and active threads are distinguishable and independently filterable.
- Reply, edit, delete, resolve, reopen, and navigation behavior has an explicit
  extension-owned lifecycle.
- Word-only collaboration and Office round-trip behavior are identified as
  separate integrations rather than assumed Markdown features.
- Printing/export behavior is explicitly designed rather than inferred from
  normal Markdown rendering.

## Detailed implementation plan

The implementation phases are kept in the separate [008-word-comment-implementation-plan.md](008-word-comment-implementation-plan.md) document so this assessment stays focused on scope and decisions.

## Follow-up work

Before implementation, select a storage model and a source-anchor strategy,
then add fixtures that cover:

- selected text and insertion-point comments;
- repeated-text and structural Markdown edits;
- split, moved, deleted, and renamed source sections;
- active, resolved, reopened, and deleted threads;
- draft persistence and stale selections;
- Contextual/List navigation and keyboard accessibility;
- @mention and task behavior only if an authenticated provider is in scope;
- Markdown export, DOCX export, printing, and round-trip with Word;
- permissions and co-authoring with an explicitly selected provider.
