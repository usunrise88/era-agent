# Agent Note: Bind organization knowledge bases and keep hint text legible

Status: implemented

English | [中文](2026-11-29-atlas-knowledge-bindings-and-hint-contrast.zh.md)

## Problem

0.3.3 shipped four defects that share one shape: a piece of state pointed at the wrong store or the wrong theme, and the failure surfaced somewhere else.

**Agents kept a retired model id.** The 0.3.2 work taught provisioning to move `chat.default_model_id` and Assistant rows off the retired `dialogist::qwen-3.8-27b` model onto whatever `ai_gateway.default_model` reports. It never touched the `agent` table, whose `model`, `planModel`, and `smallModel` columns are also foreign keys into `user_model`. The seeded builtin Agents kept the retired row id, so opening one reached chat with nothing sendable and the composer asked the user to choose a model they already had. The owner's log at 19:26:46 shows exactly that: provisioning synced `dialogist::qwen3.6`, and the same second logged `Composer model is unavailable` with `reason: model_missing` for `dialogist::qwen3.6`.

**Agent create rejected a knowledge base the picker had just shown.** The user picked Atlas from the knowledge step, and create failed with `KnowledgeBase with id 'ca2d135a-a876-44c0-9cad-c7fb058a7bd9' not found` — four times, from both the manual and the auto path. On an Atlas install the picker lists the organization's bases through `atlas.kb.list`, and that id lives in Atlas. `AgentService.assertKnowledgeBasesExistTx` looked it up in the local `knowledge_base` table, which never holds an Atlas id, so every pick was rejected. The `agent_knowledge_base` foreign key enforced the same wrong assumption at the database level, so even a passing validation would have failed on insert.

**Auto generation looked broken but was the same rejection.** Auto create streams a draft, merges it, and submits through the same create call. Its generated `knowledgeBaseIds` reference the same catalog, so the create failed for the same reason and the dialog fell back to the entry view. There was no separate auto-generation bug.

**Hint and tooltip text disappeared.** The shared tooltip is `bg-neutral-900 text-neutral-50`. The Aero light override repainted `[data-slot='tooltip-content']` to an opaque white surface but left that near-white text alone: 1.04:1, effectively invisible. Several hints used `text-muted-foreground/60`, which composites to 2.35:1 on the light canvas, and the era `--foreground-tertiary` token was 2.76:1 light / 4.34:1 dark — all below AA.

## Decision

Provisioning now repoints Agents in the same write transaction that hides the retired Dialogist row, through a new `AgentService.repointAgentModelsTx` that takes the retired ids and the replacement. The table owner does the write, so no other module carries an ad-hoc `UPDATE agent`. A one-shot `DialogistAgentModelSeeder` covers the window before the gateway answers and installations that never sign in again; it creates the fallback model row only when an Agent actually needs it, so a gateway-less install does not gain an unusable model.

Both knowledge-base junction tables drop their foreign key to `knowledge_base` and keep only the cascade to their owner. A binding stores whatever id the active brand's picker offers. Validation in `AgentService` keeps the local lookup for a local install and skips it when `atlasKnowledge` is on, because Atlas is the authority for those ids. Deleting a local base now clears its bindings explicitly, through the agent and assistant services, since the database cascade no longer runs; this also fixes the same FK failure on the assistant side, which the picker never reached only because the agent dialog failed first.

A base that really belongs elsewhere gets a sentence instead of a bare id. `AtlasKnowledgeService.assertKnowledgeBasesReadable` asks Atlas for each id before the Agent row is written; a 404 becomes `AtlasKnowledgeBaseUnavailableError`, which names the active organization and says to ask an administrator. Atlas answers 404 both for an unknown id and for another domain's base, so the message does not claim to know which. A non-404 failure (Atlas unreachable) does not block the save: the binding the user just picked must not be rejected because a courtesy check timed out.

Hint and tooltip contrast is fixed at the token and component level. `--muted-foreground`, `--foreground-tertiary`, and `--foreground-disabled` now clear 4.5:1 against every surface the theme paints (light: 5.65/4.67; dark: 6.39/5.41). The era theme paints one tooltip pair — `--tooltip-surface` / `--tooltip-foreground` — with an explicit `color`, so the shared component's palette cannot survive a theme flip. The `text-muted-foreground/{45,50,60,70,80}` hints in the shared entity selector, select dropdown, and send button use the plain role instead of an opacity that dilutes it below AA.

## Alternatives considered

- Migrating Agents in the renderer (on read) would hide the bad row rather than repair it, and every consumer would need the same shim.
- Extending the seeder instead of provisioning would leave a signed-in install wrong until the next restart.
- Validating an Atlas id against the local table with a fallback to "trust anything" loses the local install's real check, where an id with no row is a bug worth naming.
- Keeping the foreign key and inserting a shadow `knowledge_base` row for every Atlas base would duplicate organization state into local storage and need a reconciliation path.
- Listing all bases to prove visibility would re-introduce a pagination false positive on an organization with more than one page.
- Raising `--foreground-tertiary` to the same value as `--muted-foreground` collapses the hierarchy the design system asks for; both roles were moved, keeping tertiary visibly quieter but still AA.
- Setting only the tooltip background to a token pair per theme (four values) instead of one pair swapped by the `.dark` scope would let the two themes drift apart again.

## Consequences

An upgraded install that never signs in again is repaired at startup by the seeder rather than only on the next provisioning refresh. The seeder creates a visible model row the gateway may not actually serve, which is the same fallback the seeder-scaffolded default already used; the next successful provisioning sync renames or replaces it. Dropping the knowledge-base foreign key means a stale binding to a deleted local base is now the service's responsibility, so the delete path must keep clearing both junction tables — the populated-migration test pins the schema change and the service test pins the cleanup. `assertKnowledgeBasesReadable` costs one Atlas request per bound base on create and per added base on update, deliberately not on every render; a base already bound is not re-checked, so a stale one cannot block unbinding. Contrast is now asserted from the authored CSS, so a future token edit that drops a role below AA fails a test instead of shipping.

## Verification

- Regression — `src/main/enterprise/dialogist/__tests__/DialogistProvisioningService.test.ts`: a seeded Agent (primary and plan slot) on `dialogist::qwen-3.8-27b` moves to `dialogist::qwen3.6` in the same sync that hides the retired row, while an Agent on the user's own model is untouched.
- Regression — `src/main/data/db/seeding/seeders/__tests__/dialogistAgentModelSeeder.test.ts`: the one-shot seeder repoints all three model slots, hides the retired row, leaves a user-chosen model alone, creates no fallback row when no Agent needs it, and does nothing for an empty library.
- Regression — `src/main/data/services/__tests__/AgentService.test.ts`: an organization base id binds on an Atlas install; a local install still reports a missing id as `KnowledgeBase` and leaves no Agent row; deleting a local base through the service drops only that binding.
- Regression — `src/main/data/services/__tests__/KnowledgeBaseService.test.ts`: deleting a local base clears its agent and assistant junction rows.
- Regression — `src/main/enterprise/atlas/__tests__/AtlasKnowledgeService.test.ts`: an owned base passes, another domain's base fails with a message naming the organization, and an unreachable Atlas does not block the save.
- Regression — `src/main/data/db/__tests__/applyMigrations.populated.test.ts`: a populated database keeps its existing bindings across the table rebuild, accepts an organization id afterwards, still cascades on the owner side, and leaves `foreign_key_check` empty.
- Regression — `src/renderer/assets/styles/__tests__/eraContrast.test.ts`: every hint role clears 4.5:1 on each surface the theme paints in both themes, and the tooltip paints its foreground rather than only its background. Reverting the stylesheet fails eight of these ten assertions.
- Regression — `src/renderer/hooks/resourceCatalog/__tests__/autoConfigure.atlas.test.ts`: the creator skill sees the organization base id and the parsed draft keeps it, which is the input the failing create depended on.
