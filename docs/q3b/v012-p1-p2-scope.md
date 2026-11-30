# V0.1.2 P1/P2 — review scope and acceptance

User approved the MD3 V0.1.2 roadmap on 2026-11-30. This PR is a partial milestone,
not the complete version. Retain the existing site URL and the current frontend.

## Required behavior

- Keep existing reviewed-content digests, exact-word lookup, preparation deadline,
  first-attempt history, spelling, replay, backups, media and layout intact.
- Parse each dictionary entry/sense independently. Prefer a sense's own pronunciation;
  a nested subsense inherits its parent's sound if it has no override. Malformed optional
  provider fields must not crash otherwise usable senses.
- Inspection is explicitly unreviewed and is not a new public endpoint. Exact phrases
  match their own entries. A generic `meta.stems` occurrence is not sufficient evidence.
  An explicit `ins[].if` match may be linked to the lemma for human review, but only
  that inflection's audio can represent its sound. No base-word audio substitution.
- Keep homographs/parts of speech and their recordings separate. Reject invalid audio
  IDs and British-labeled recordings from US candidates. This milestone adds no UK adapter.
- Prepare five independent text candidates: ice, you, record (verb), borrow, ice cream.
  Require Chinese/English definitions, three translated examples, useful usage and
  a detailed explanation. Generated output cannot declare itself reviewed/ready or
  supply fabricated IPA/audio/citations. Structure validation is not semantic validation.
- Use the fixed Beijing `qwen3.7-flash-2026-07-15` model and the account's workspace
  Base URL. No model fallback. API Key never enters Git, frontend, logs or CI.
- This task has a CNY 1 ceiling and at most 10 calls. Reserve CNY 0.01 per bounded request
  in a persistent, exclusive ledger before sending it. No automatic retries or reservation
  refunds after interruption. Repeated cases are not resent. Stop on failures or missing
  usage. Rates are estimates from provider token usage; verify the actual account bill.
  The ledger controls this local tool, not unrelated API/account activity.

## Local setup and verification

The operator uses a private JSON config **outside the repository** with mode 600:
`{"apiKey":"…","baseUrl":"https://WORKSPACE.cn-beijing.maas.aliyuncs.com/compatible-mode/v1","model":"qwen3.7-flash-2026-07-15"}`.
Use the real workspace endpoint; never substitute a guessed ID.

Explicit invocation (paths must be supplied by the operator):

```sh
node scripts/run-q3b-qwen.mjs --config /PRIVATE/config.json --output /PRIVATE/v012-20261130-results --approved-cny 1
```

Keep the same results directory across invocations. Do not delete/reset the budget or
choose another output directory to evade the task-wide cap. Any extra calls need to be
within the original task authorization; uncertain billing stops further execution.
The tool does not create/activate an account or prove that a key works without a real call.

Run the existing full build/test/lint checks and independent R1 repository audit.
External calls are replaced only at the network boundary in automated tests. A green
suite does not prove dictionary access, real sound playback or lesson quality.

## Outstanding acceptance / no merge authorization

- Existing live dictionary health reports unconfigured; do not infer invalid credentials
  or silently enable production queries. Real lookup/audio need an approved isolated setup.
- Qwen Key/Base URL are not configured yet. No real Qwen output or billing evidence exists.
- P3 cache/recovery and P4 broad/real-user vocabulary are future tasks within V0.1.2.
- No new learning UI/preview is delivered by this PR; do not claim it is ready for user
  learning acceptance. Keep the PR draft until applicable external checks are addressed.
- R1 must cover repository-owned frontend, backend, content/config, persistence/media,
  tests and CI. Classify confirmed bugs, risks and suggestions separately with P0–P3,
  evidence/impact/minimal fix. Historical or out-of-scope findings remain visible.
- No merge, main write, Worker deployment or Pages deployment is authorized.

## Provider references (verified 2026-11-30)

- [Merriam-Webster learner API](https://dictionaryapi.com/products/api-learners-dictionary)
- [Dictionary fields: prs, ins, sense](https://dictionaryapi.com/products/json)
- [Alibaba OpenAI-compatible endpoints](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope)
- [Alibaba pricing](https://help.aliyun.com/zh/model-studio/model-pricing): fixed-model Beijing <=32K,
  CNY 0.2/million input, 0.8/million output, non-thinking; recheck if the model or rates change.
