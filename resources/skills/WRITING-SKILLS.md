# Bundled writing-quality skills

Three third-party skills that remove AI writing tells, shipped as-is (MIT) so agents can
clean up prose instead of producing templated text. They overlap by design: each one is a
different lens on the same failure, and the order below is the intended one.

| Skill | Upstream | What it contributes |
| --- | --- | --- |
| `humanizer` | https://github.com/blader/humanizer (v4.0.0) | Rewrite pass: the pattern catalogue — not-X-but-Y contrasts, staged openers, one-line closers, forced triads, dashed asides, inflated claims |
| `stop-slop` | https://github.com/hardikpandya/stop-slop | Checklist of stock phrases and sentence shapes, with `references/` for phrase, structure and example lookup |
| `avoid-ai-writing` | https://github.com/conorbronsdon/avoid-ai-writing (v3.39.1) | Severity levels, voice profiles, a detect-only mode, and the "do not add" list for rewrites: invented facts, a borrowed personal voice, dramatization |

Order of use when several apply: `humanizer` for the rewrite itself, `stop-slop` to sweep
for leftover stock constructions, `avoid-ai-writing` for a graded audit or when the user
asks for a specific voice or a detect-only pass.

Licences: all three are MIT, and each directory keeps its own `LICENSE`. Upstream changes
are not patched locally — re-vendor the file instead of editing it, so the next update is
a clean copy.
