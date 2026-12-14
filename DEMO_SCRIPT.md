# SpecLock — 5-Minute Founder Pitch & Demo Script Outline

Strict 5-minute ceiling aligned to the Volopay Product & Tech Assignment brief.

---

## 1. Who You Are (0:00 – 0:45 | 45 sec)
- Introduce yourself, engineering background, and focus on building reliable B2B workflow systems where deterministic state and auditability matter.

## 2. Your Best Work (0:45 – 1:15 | 30 sec)
- Highlight one concrete engineering achievement with measurable impact (latency, reliability, cost reduction, or production scale).

## 3. Why This Business Will Win (1:15 – 2:15 | 1 min)
- **Target Buyer:** Custom CNC, 3D-printing, and sheet-metal job shops (5–100 employees) drowning in spec changes over email, Slack, and PDFs.
- **The Problem:** Customers ask for mid-flight dimension/material changes; shops accidentally machine outdated specs or lose track of what the customer actually approved.
- **Why SpecLock + Claude Wins:** Claude already sits in the engineer/buyer's workflow to interpret messy emails/drawings—and the customer pays for Claude. SpecLock provides what chat cannot: **immutable revision snapshots, cryptographic customer sign-off links, atomic audit trails, and hard database-level production gating**, with **zero AI API cost inside SpecLock**.

## 4. Live End-to-End Demo (2:15 – 4:15 | 2 min)
1. **Claude &rarr; Database (via Remote MCP):**
   - Prompt in Claude: *"Create a work order for 20 black PETG mounting brackets, width 40 mm, for customer Northstar."*
   - Show Claude invoking `create_work_order` and returning the generated order code (e.g., `BR-105`).
2. **Human Operator Edit in Deployed Web App:**
   - Open SpecLock dashboard, click `BR-105`, edit finish/notes, save, refresh page to show real persistence.
3. **Claude Proposes a Revision:**
   - Prompt in Claude: *"Propose changing the width on BR-105 from 40 mm to 45 mm."*
   - Refresh `/orders/[id]` and show:
     - Status moved to `Awaiting Approval`
     - Deterministic before/after diff (`40 mm -> 45 mm`)
     - Active applied spec is still `40 mm`
4. **Server-Enforced Production Gate:**
   - Click **Mark Ready for Production** &rarr; show server rejecting it (`PRODUCTION_BLOCKED` while pending revision exists).
5. **Customer Token Approval & Release:**
   - Generate customer approval link, open `/approve/[token]`, click **Approve Specification** (and show old regenerated links fail).
   - Return to `/orders/[id]`, click **Mark Ready for Production** &rarr; succeeds and locks order!

## 5. The Money (4:15 – 5:00 | 45 sec)
- **Unit Economics:** \$0 AI token cost per customer (BYO Claude). Hosting (Vercel + Railway + Supabase) costs < \$1–\$2/workspace/month at scale.
- **Pricing:** \$99/month per job shop (unlimited orders + customer approval links) or \$249/month Pro (multi-operator roles & ERP export). >95% gross margin.
- **First 100 Customers:** Direct outreach to Xometry/Protolabs partner machine shops, CNC/3D-print founder communities, and hardware startup hardware-ops leads.
- **1-Year / 3-Year Vision:** Year 1: 150 shops (~\$180K ARR). Year 3: Standard specification & ECO control layer for distributed contract manufacturing (1,500+ shops, ~\$2.5M+ ARR).
