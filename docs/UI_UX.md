# UI/UX Guidelines

## Shared React UI Architecture

- Pages and domain components compose shared primitives; they do not restyle
  native controls independently. Use `AppButton` for buttons, `AppNavLink` for
  application navigation, `AppDrawer` for assistants/drawers,
  `ConfirmationDialog`/`ConfirmSubmitButton` for consequential actions, and the
  shared list components in `list-controls.tsx` for lists.
- Shared primitives own shape, spacing, focus, disabled, busy, dark-mode, and
  feedback behavior. Call sites supply semantic variants (`primary`,
  `secondary`, `danger`, or `ghost`) and domain content, not copied class strings.
- Server components fetch and authorize data. Client components own transient UI
  state such as selection, tabs, drawers, pending controls, and confirmation.
  Server actions own mutations and revalidation. Keep those boundaries explicit.

## Application Shell And Navigation

- Completed work and server notices appear as green bottom-right toasts; errors
  appear as red bottom-right toasts (`showAppToast` from
  `components/action-feedback.tsx`). Do not use browser `alert` or `confirm`.
  Destructive or consequential operations must use the shared in-app
  `ConfirmationDialog` (or `ConfirmSubmitButton` for server-action forms), with
  clear consequences and an explicit cancel choice.
- There is deliberately no generic per-click toast (no `Opening…`/`Working…`/
  `Updating…`/`Page ready` message on every click, submit, or change) — that
  layer existed but was removed for being noisy on every interaction. The only
  per-click feedback is the clicked control dimming briefly via
  `data-action-pending` (styled in `globals.css`) while a route or server
  action settles; use `data-action-feedback-ignore` on a control to opt it out
  of even that dim.
- Navigation additionally starts the shared animated gradient progress bar before
  the route transition and keeps it visible until the destination is ready.
  Use `startNavigationFeedback()` before `router.push`/`router.replace` calls;
  regular Next.js links are detected automatically.

- Use a Material 3-inspired visual language: tonal surfaces, rounded containers,
  restrained elevation, clear focus rings, and touch targets of at least 44 px.
- The main sidebar uses drill-in navigation, not nested dropdown accordions. Its
  root level shows standalone destinations and handling sections. Selecting a
  handling section replaces the sidebar list with only that section's entries and
  a compact link back to `Overview`.
- Every non-overview dashboard page shows a top-left breadcrumb using real links:
  `Overview / Handling section / Current page`. Do not add a second page-specific
  back link when the shared breadcrumb already represents that path.
- In a drill-in sidebar, keep the handling-section name compact and subordinate to
  the navigation rows. Do not add generic labels such as `SECTION`; destination
  rows should be the strongest elements and use filled hover/active surfaces.
- Navigation destinations must use Next.js `Link` elements. Buttons are reserved
  for changing local UI state, such as entering a navigation section or opening a
  settings panel.
- Keep appearance controls in a clearly labelled `Settings` menu near the bottom
  of the application shell. Offer System, Light, and Dark modes explicitly; leave
  room in this menu for future user preferences.
- Navigation and settings must remain usable at mobile widths. The sidebar becomes
  a modal drawer with a visible menu trigger and dismissible backdrop.
- Shared shell behavior belongs in `dashboard-shell.tsx`, `sidebar-nav.tsx`, and
  shared components. Do not create page-specific sidebars or theme controls.

## Dashboard Visuals

- Dashboard charts must use theme-aware colors derived from `resolvedTheme`, not
  the configured `theme` value, because `theme="system"` can resolve to dark mode.
- Charts need a legible zero-data state; never leave an empty plotting rectangle
  that looks broken. Preserve axes for context and overlay a short explanation.
- Prefer restrained area/line charts for short operational trends, with subtle
  grid lines, units on numeric axes, rounded tooltips, and accessible contrast in
  both light and dark themes.

## Lists And Search

The shared list framework in `apps/web/components/list-controls.tsx` is the
mandatory contract for every list implementation, including tables, record
selectors, and side panels. Define columns once, declare `selectionMode`
(`"multi"` or `"single"`), and expose actions through
`ListCommandToolbar` rather than duplicating row-specific controls. Use
`ListSurface` for bordered table surfaces and `ListSidePanel` for persistent
selectors. Rows must be selectable from any non-control area of the row and
expose `aria-selected`; keyboard Enter/Space should perform the same
selection. A list marked non-editable may still use the same search, sorting,
and selection primitives without exposing edit commands. Do not create an
ad-hoc list outside this framework.

For ordinary scalar CRUD collections, use `EntityList` from
`apps/web/components/entity-list.tsx`. It takes the opaque resource identity,
rows, a `ListDefinition`, permission result, and declarative columns, then
owns the repeated refresh/search/selection/toolbar/create/delete/table wiring.
Column `input` definitions drive creation and editing in the table.
Custom `edit` renderers support specialized controls. `commands` own bulk/domain actions,
`summary`/`footer` own aggregates, and `tabs` partitions one live entity into
independent lanes. Ordinary linked-card selectors and side panels use
`sideList`. All mutations remain typed tenant-scoped server actions. Reserve
`EntityList.render` for genuine multi-record workflows and matrices; consume
the controls supplied to that callback instead of importing list hooks in the
page.

CRUD-enabled lists give `EntityList` an opaque typed resource from
`apps/web/lib/list-resources.ts`. Its internal shared controller dispatches
through the server-only allowlist in `list-resource-registry.ts`, where module
authorization, parameter validation, tenant/actor predicates, projection, and
row mapping are defined. Do not create a refresh action per entity, and never
let the browser select a table, tenant, columns, or arbitrary query filters.
After successful CRUD, the framework replaces only matching mounted list rows
plus explicitly invalidated dependent lists. Do not require a browser reload or
use route-wide `router.refresh()` for ordinary list CRUD.

List pages and list sections must use one consistent search pattern.

- Ordinary tables declare searchable/sortable columns on `EntityList`; only
  approved `render` workflow/detail exceptions use the supplied
  `controls` with `SortButton` and `ListSearchPanel`.
- `ListSearchPanel` shows one always-visible LOV select for every column with an
  accessor. Omitting the accessor is the explicit way to make a list attribute
  non-searchable. Do not use a Google-style general text box for ordinary list
  filtering. Advanced query syntax stays hidden in a separate `Advanced`
  disclosure until explicitly selected.
- Advanced/search dialogs inside table surfaces must use fixed viewport positioning,
  a viewport-based maximum height, and their own vertical scrolling. Never position
  them inside an `overflow-x-auto` list container where they will be clipped. Use
  the native Popover API for light-dismiss behavior when the dialog is opened from
  a list Search button.
- Keep the search surface collapsed by default. LOV selections are drafts until
  the user selects the explicit `Search` action; only then update the visible rows.
- Creation is owned by `ListSurface`: providing `onCreate` displays its built-in
  icon-only `+` as the leftmost list-toolbar command, while `canCreate` and
  `createDisabledReason` express the real permission. Set `create.inline` and
  define each editable column's `input` once for both New and Edit. New inserts
  one row below the headers. Edit changes the selected row in place. Save and
  Cancel stay in the toolbar. Both actions restore the saved column layout.
  Use `createOnly` for transient fields such as an initial password. Reserve
  `renderRow` for coordinated controls such as invoice numbering. Keep command
  panels for separate tasks such as permission configuration.
- Use the shared LOV control for reference columns. The accessor supplies
  the visible label and `lovValue` supplies the stored ID. Set `lovSource` for
  server lookups or supply row-specific `options`. Use `track` on a field
  that controls another field and `resetKey` on the dependent control to
  discard stale values when its parent changes.
- Do not show instructional selection copy such as “Select rows to manage
  records”. Show the selected count only after the user has selected records.
- Editable lists use a selection toolbar above the list. Multi-select lists show a
  leading checkbox column and top-level Edit plus domain actions such as Deactivate
  and Reactivate; do not repeat text actions on every row. Edit requires exactly
  one selected record, while compatible state actions may apply to many records.
- A list explicitly configured with `selectionMode: "single"` omits the checkbox
  column and bulk toolbar; it exposes the edit action only for its selected/current
  row. Multi-select is the default for editable operational lists.
- When one live entity is divided into lanes, use `EntityList.tabs`. When two
  or more independent related lists belong to the same work surface, use
  `EntityListTabs` with a top `tablist` instead of stacking full tables. Each
  tab retains its own list search, selection, and actions; arrow keys plus
  Home/End must navigate the tab bar.
- Do not add inline filter rows inside `<thead>`. Put the top-right `Search` button/panel above the table inside the same bordered table surface.
- The search panel must expose all meaningful list columns, including dates and numeric columns. Use `searchInput: "date"` for date columns and `"number"` for numeric columns when useful.
- Keep advanced search enabled through `ListSearchPanel`; do not build one-off query boxes per page.
- Wrap table surfaces as an outer bordered `overflow-hidden` container, then put the actual table in an inner `overflow-x-auto` container when horizontal scrolling is needed.
- Searchable list labels should match the visible table headers so users can move between column search and table scanning without translation.
- Editable operational lists should expose a compact pencil edit button in the list toolbar, not hidden row text links.
- When a list supports bulk correction, add a leading checkbox column with a select-visible checkbox in the header and a clear selected-count label in the toolbar.
- Editable lists should edit in place. When the user selects rows and clicks the toolbar pencil, the selected records become editable inside the table itself and the toolbar switches to `Save` and `Cancel`; do not open a separate edit dialog for ordinary table record edits.
- Empty fields in inline edit mode mean “blank this value” only when the field is naturally optional. Required operational fields should keep their current value visible in the input so accidental blanks are obvious before save. Explicit status changes must run the same server validation as document imports.
- User-blocking validation should appear as a bottom-left toast and must also be enforced in the server action.

## Auction Number Formats

Auction identifiers are similar but not interchangeable.

- **Dispatch no.** uses four digits: `0001`, `0004`, `0123`.
- **Invoice no.** and **lot no.** use four digits when numeric: `0951`, `0058`.
- **Auction sale no. / target sale no.** uses three digits: `019`, `023`.
- Code should use `formatFourDigitNo` for dispatch, invoice, and lot numbers, and `formatSaleNo` for `target_sale_no` and sales overview/detail display. Both functions render their numeric values as four digits.
- Multiple brokers can participate in the same auction sale number. Any sale-level overview grouped by sale number must show all participating brokers, not a single overwritten broker.

## Shared list display preferences

- The gear menu on every framework table includes **Arrange / hide fields**.
  Move fields with the up/down buttons, choose visible fields, then Save;
  Cancel discards the draft and Reset restores the declaration's field order.
- Preferences (including mode and widths) persist in browser local storage,
  keyed by authenticated factory, user, and list/tab scope. They survive sign-out
  and later sessions in the same browser, but do not sync between devices.
  Old unscoped preferences are not adopted by another account.
- At least one field remains visible. New fields appear automatically; removed
  fields are ignored. Hidden display fields remain searchable.
- While creating or editing, show all fields in original order with horizontal
  scrolling, then restore the saved layout. This preserves positional custom
  create rows and makes every required input reachable.
- Footer renderers use the framework-provided `columns` order and field keys,
  never positional totals. Selection controls are not configurable fields.
- Card side rails and custom workflow/matrix renderers do not have table-column
  layouts and are not affected by table display preferences.

## Detail Pages

Detail pages are operational work surfaces. Keep the user anchored on the record they are editing or reviewing.

- Use `DetailWorkspace` from
  `apps/web/components/detail-workspace.tsx` as the common detail-page shell.
  It owns the responsive record rail, page header, command order, state
  indicator, and main content slot. Page modules provide typed lifecycle steps,
  domain commands, and tenant-safe entity actions; the shared component must
  never infer a table, tenant, permission, or server mutation.
- Invoice Details, physical Dispatch Details, and Sale Details are the reference
  adapters. Their route modules retain domain data mapping and permissions while
  the shared shell owns the repeated rail, header, lifecycle, and record-panel
  presentation.
- The shared detail header keeps commands together on the left in this order:
  `+ New`, `Search`, `State`, `Delete`, then optional page-specific commands.
  Keep the compact current-state indicator on the right. On narrow screens both
  groups may wrap, but their order and semantics must remain unchanged.
- `State` opens a compact list of the page adapter's allowed lifecycle commands;
  use direct command labels and do not explain transitions inside the menu. The
  compact current-state indicator shows the active step and operational metric,
  then expands on pointer hover or keyboard focus to reveal the full lifecycle.
  Lifecycle availability remains domain-specific and must also be enforced by
  the server action.
- Supply deletion to `DetailWorkspace` as an entity-specific typed callback.
  The common shell owns the dustbin command and shared confirmation dialog;
  authorization, tenant scoping, dependency checks, and the destination after a
  successful delete remain in the page's domain adapter.
- Use `DetailRecordPanel`, `DetailField`, and `DetailEmptyPanel` for the common
  details-group structure. Keep the unique form and related `EntityList`
  content in page-specific children so later detail-page migrations require
  adapters instead of copied shells.
- Detail workspaces include a shared header control to collapse or restore the
  record rail. `DetailRecordPanel` groups are expandable by default and provide
  their own accessible collapse control, so dense details can be reduced without
  losing the record context or page-specific actions.
- Lifecycle cards should show useful operational metrics instead of decorative step numbers: issue count, re-print count, sold/total, prompt date, or pending document state.
- Keep field editing inside the main details group. Use a compact edit icon in the group header; avoid detached page-level edit buttons.
- Move dense record metadata into a compact side panel when the main page task is table-heavy. The main column should carry the active work surface; the side panel should carry facts, actions, and owner-only edit controls.
- Dashboard content is top-left oriented and fills the available viewport width;
  do not center it inside a fixed maximum-width wrapper. Responsive grids should
  add usable columns as space grows while preserving `minmax(0, 1fr)` for dense
  operational tables.
- Persistent selector/record side panels use the page padding as their outer
  breathing room, float with rounded corners and subtle elevation, and stretch
  through the available viewport height on desktop without touching the bottom.
  Their header stays fixed within the panel and only the list body scrolls.
- Avoid navigation for supporting workflows that belong to the current record. Use an in-page side drawer or modal for uploads, confirmations, and secondary tools, then navigate only when a review screen is the next required step.
- Replace text links that trigger a workflow with buttons. A click should produce visible confirmation, such as an opened drawer, dialog, or inline panel, before any file upload or state-changing action.
- Side drawers should be scoped to the current record, show the record identity, and contain the relevant actions only. Do not send the user to a generic overview when the task can be completed in context. Upload drawers should use dense one-line rows where possible: document name/purpose on the left, choose-file and upload buttons on the right.
- Tables on detail pages should show explicit user-facing statuses. Do not collapse meaningful states such as `sold`, `shutout`, `invoiced`, `re-print`, or `missing` into vague labels when the exact state matters operationally.
- Detail tables should surface preventable operational issues at entry time, not only after document reconciliation. For dispatch lots, show immediate warning chips for likely broker/store problems such as below-minimum net weight.
- Draft detail pages should expose one direct confirmation action to the users allowed to enter the draft. After confirmation, only owners should be able to edit or correct the confirmed record.
- Do not hardcode operational validation thresholds. Broker/grade min-kg shutout rules live in Auction setup, and should only auto-shutout lots when the rule's apply toggle is enabled.

## Auction Workflow UX

- Dispatch detail stops at `catalogued`. Its state cards should only represent draft, GRN, and catalogued/ACK progress.
- Valued, sold, settled, withdrawn, and re-print are sales-detail lot lifecycle states. Show and edit those on Sales Detail, not as dispatch-level state cards.
- Tea grade setup must support owner-editable aliases, displayed in the grade list beside the canonical code/name. Broker document imports should normalize grade aliases before showing reconciliation rows, so alias-only spelling differences are not presented as operational mismatches.
- Acknowledgement, valuation, and sellers contract uploads belong on Sales Detail, grouped by broker for that sale. Keep them behind a `Document reconciliation` button that opens a side assistant panel; do not leave the full upload workflow inline above the lot list. Do not place document reconciliation actions on Dispatch Detail.
- Document reconciliation should map by auction sale number, broker, and invoice number across all dispatches in that broker/sale group.
- Re-print is a history-preserving lot state. When a lot is marked `re-print`, keep the original lot visible in Sales Detail; when the same invoice is later added to a new dispatch, link the new lot through `reprint_source_lot_id`.
- Sales Detail lot lists must show all sale lots with invoice(s), lot attributes, explicit state, sale-line values when available, and `Re-print count` defaulting to `0`.
- Sales Detail lot lists are the manual correction surface for sale-stage fields. They should be placed above the dispatch-summary list and support multi-select inline edits for status, buyer, price/kg, proceeds, VAT, and guarantee. The inline edit row should also include the editable lot fields shown in the list: invoice(s), lot no., grade, bags, kg/bag, and sample kg; net kg is computed from weights.
- A lot cannot be manually changed to `sold` unless the resulting row has Price/kg, proceeds, and VAT values.
- Once a sale reaches `settled`, Sales Detail invoice/lot editing is locked. Users may still search and inspect the list, but row selection and edit actions should be disabled and the server action must reject stale edit submissions.
- Keep a dispatch-side Re-print Overview list for tracking invoices marked re-print. It should be a searchable list, not a separate re-print detail workflow.
- Re-print Overview is chain-aware: one row per original invoice chain shows every
  re-print sale, eventual sold sale, re-print count, cumulative sample kg,
  remaining kg, actual sold kg, and ordered status history.
- Manual Re-print requires an additional sample-kg input. Sales Detail inline
  editing remains the correction surface for cumulative sample kg, status, and
  eventual buyer/sale values when document analysis is not used.
