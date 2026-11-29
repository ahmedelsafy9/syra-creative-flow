# Approval message

Send this before every paid generation or extension, filled from the dry-run result. One clip per message.

---

**Clip [id]: [what it covers, e.g. "audio 13.7 – 28.5 s, second sentence"]**

**Prompt**

> [the complete prompt, exactly as it will be sent]

**Settings (read back from Flow)**

| | |
|---|---|
| Model | [verified.model] |
| Length | [verified.duration_s] s |
| Resolution | [verified.resolution] |
| Aspect ratio | [verified.ratio] |
| Outputs | [verified.count] |
| Mode | [Frames / Ingredients / Scene Extend] |

**References**: [each one and what it is for, or "none"]

**Cost**: Flow quotes **[credit_estimate] credits**. Balance now: [credits_balance]. [or: "Flow showed no cost for this setup."]

**Notes**: [warnings from the dry run, or "none"]

Generate this clip for [credit_estimate] credits?

---

After a yes: repeat the identical call with `auto_confirm: true` and the `approval_token`. Change nothing else. If anything has to change, this approval no longer applies.
