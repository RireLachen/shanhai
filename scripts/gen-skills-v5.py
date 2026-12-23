#!/usr/bin/env python3
"""v5 技能配置生成器（设计期种子数据，不是运行时脚本）。

输入：docs/data/heroes-v3.csv（100 名英雄的 类型/品阶）
输出：docs/data/skills-v5.csv（每名英雄 1 主效果 + 0–2 修饰 + 参数）
规则来源：PRD v5 §5.3.3（类型→主效果）、§5.3.4（品阶分段、组合上限）、DV-187~189（参数区间）

注意（X-v5-08）：
- 可修饰池在生成期先剔除主效果，避免 splash+splash 这类"修饰=主效果"的非法组合；
- 重跑会改变 100 名的组合分配（按类型内序号轮转），**skills-v5.csv 才是已验收的数据源**；
  若确需重跑，必须重跑 V5-01~06 并复核 AC-180/181。
"""
import csv, collections, json, math, pathlib

ROOT = pathlib.Path(__file__).resolve().parent
HEROES = ROOT / "heroes-v3.csv"
OUT = ROOT / "skills-v5.csv"

RANK_ORDER = {"R": 0, "SR": 1, "SSR": 2, "UR": 3}

# 主效果定义：区间 [min, max]、目标数、备注
MAIN = {
    "stun":        dict(cat="control", lo=0.4,  hi=1.2,  targets=(1, 3), unit="s"),
    "knockback":   dict(cat="control", lo=0.3,  hi=0.8,  targets=(1, 2), unit="格"),
    "slow":        dict(cat="control", lo=0.20, hi=0.40, targets=(1, 3), unit="pct", dur=(3, 5)),
    "root":        dict(cat="control", lo=0.6,  hi=1.5,  targets=(1, 1), unit="s"),
    "silence":     dict(cat="control", lo=1.5,  hi=3.0,  targets=(1, 1), unit="s"),
    "multihit":    dict(cat="output",  lo=0.35, hi=0.60, targets=(1, 1), unit="pct", hits=(2, 4)),
    "chain":       dict(cat="output",  lo=0.70, hi=0.90, targets=(1, 1), unit="pct", jumps=(2, 4)),
    "splash":      dict(cat="output",  lo=0.60, hi=0.90, targets=(2, 3), unit="pct"),
    "pierce":      dict(cat="output",  lo=0.70, hi=0.70, targets=(2, 3), unit="pct"),
    "spiritRegen": dict(cat="support", lo=1.0,  hi=3.0,  targets=(1, 1), unit="pt"),
    "hasteAura":   dict(cat="support", lo=0.10, hi=0.20, targets=(1, 1), unit="pct"),
    "mark":        dict(cat="support", lo=0.10, hi=0.25, targets=(1, 3), unit="pct"),
    "bounty":      dict(cat="support", lo=1.0,  hi=3.0,  targets=(1, 1), unit="gold"),
}

# 类型 → 主效果候选 + 可修饰（PRD 5.3.3；"弓弩行"按类型归并，见设计 X-v5-03）
TYPE_MAINS = {
    "melee":  ["stun", "knockback"],
    "ranged": ["multihit"],
    "pierce": ["pierce"],
    "caster": ["chain", "splash", "mark"],
    "support": ["hasteAura", "spiritRegen"],
    "guard":  ["slow", "root"],
}
TYPE_MODS = {
    "melee":  ["slow", "mark"],
    "ranged": ["pierce", "hasteAura"],
    "pierce": ["slow", "chain"],
    "caster": ["splash", "silence"],
    "support": ["bounty", "mark"],
    "guard":  ["bounty", "knockback"],
}
MOD_TOKENS = {"slow": "+慢", "mark": "+伤", "pierce": "+穿", "hasteAura": "+速",
              "chain": "+链", "splash": "+溅", "silence": "+默", "bounty": "+赏",
              "knockback": "+退"}

SKILL_NAMES = {
    "stun": "镇魂", "knockback": "退潮", "slow": "滞行", "root": "缚地", "silence": "噤声",
    "multihit": "连击", "chain": "传导", "splash": "荡开", "pierce": "贯穿",
    "spiritRegen": "聚灵", "hasteAura": "疾风", "mark": "破隙", "bounty": "犒赏",
}


def band_lo_hi(rank):
    """品阶决定参数分段：R 下 1/3、SR 中段、SSR/UR 上 1/3。"""
    if rank == "R":
        return 0.0, 1 / 3
    if rank == "SR":
        return 1 / 3, 2 / 3
    return 2 / 3, 1.0


def pick(main, rank, k):
    d = MAIN[main]
    lo_r, hi_r = band_lo_hi(rank)
    span = d["hi"] - d["lo"]
    a = d["lo"] + span * lo_r
    b = d["lo"] + span * hi_r
    if d["hi"] == d["lo"]:
        v = d["lo"]
    else:
        v = a + (b - a) * k
    # 保留 2 位小数（参数区间本身是 0.05 级）
    return round(v, 2)


def main_param(main, rank, k):
    d = MAIN[main]
    out = {"power": pick(main, rank, k)}
    if d["unit"] == "s":
        out["duration"] = out["power"]
        out["power"] = 0.0
    elif d["unit"] == "格":
        out["distance"] = out["power"]
        out["power"] = 0.0
    elif d["unit"] == "pt":
        out["amount"] = out["power"]
        out["power"] = 0.0
    elif d["unit"] == "gold":
        out["amount"] = out["power"]
        out["power"] = 0.0
    else:
        out["pct"] = out["power"]
    if "dur" in d:
        out["duration"] = round(d["dur"][0] + (d["dur"][1] - d["dur"][0]) * (0.2 + 0.6 * k), 2)
    if "hits" in d:
        out["hits"] = int(round(d["hits"][0] + (d["hits"][1] - d["hits"][0]) * k))
    if "jumps" in d:
        out["jumps"] = int(round(d["jumps"][0] + (d["jumps"][1] - d["jumps"][0]) * k))
    tl, th = d["targets"]
    out["targets"] = int(round(tl + (th - tl) * (0.15 + 0.7 * k)))
    return out


def main_size(main, rank):
    d = MAIN[main]
    lo_r, hi_r = band_lo_hi(rank)
    span = d["hi"] - d["lo"]
    return d["lo"] + span * lo_r, d["lo"] + span * hi_r


def main():
    rows = list(csv.DictReader(open(HEROES, encoding="utf-8")))
    by_type = collections.defaultdict(list)
    for r in rows:
        by_type[r["type"]].append(r)
    out_rows = []
    for t, heroes in by_type.items():
        heroes.sort(key=lambda r: (RANK_ORDER[r["rank"]], r["id"]))
        mods_all = TYPE_MODS[t]

        def patterns_for(main_kind):
            # X-v5-08：可修饰池必须先剔除主效果，否则会产出 splash+splash 这类非法组合
            ms = [m for m in mods_all if m != main_kind]
            pats = [[]]
            if len(ms) >= 1:
                pats.append([ms[0]])
            if len(ms) >= 2:
                pats.append([ms[1]])
            if len(ms) >= 1:
                pats.append(list(ms))
            return pats

        combos = [(m, p) for m in TYPE_MAINS[t] for p in patterns_for(m)]
        for i, h in enumerate(heroes):
            main_kind, pat = combos[i % len(combos)]
            k = (i // len(combos)) % 4  # 同一组合内的参数档位
            p = main_param(main_kind, h["rank"], [0.25, 0.5, 0.75, 1.0][k])
            mod_tokens = [MOD_TOKENS[m] for m in pat]
            skill_id = "sk_" + h["id"]
            out_rows.append({
                "heroId": h["id"], "name": h["name"], "type": h["type"], "rank": h["rank"],
                "category": MAIN[main_kind]["cat"], "kind": main_kind,
                "targets": p["targets"], "power": p.get("pct", 0) or 0,
                "duration": p.get("duration", 0) or 0,
                "amount": p.get("amount", 0) or 0,
                "hits": p.get("hits", 0) or 0, "jumps": p.get("jumps", 0) or 0,
                "distance": p.get("distance", 0) or 0,
                "mods": "/".join(pat), "modsLabel": "".join(mod_tokens),
                "skillId": skill_id, "skillName": f"{SKILL_NAMES[main_kind]}{''.join(mod_tokens)}",
                "combo": f"{main_kind}|{'/'.join(pat)}",
            })

    cols = list(out_rows[0].keys())
    with open(OUT, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(out_rows)

    # ---- 校验 ----
    combo_count = collections.Counter(r["combo"] for r in out_rows)
    print("heroes", len(out_rows), "combos", len(combo_count))
    print("max per combo", max(combo_count.values()), "min", min(combo_count.values()))
    bad = []
    for r in out_rows:
        kind = r["kind"]
        d = MAIN[kind]
        rank = r["rank"]
        lo, hi = main_size(kind, rank)
        val = float(r["power"] or r["duration"] or r["amount"] or r["distance"])
        if d["unit"] == "pct" and kind in ("slow", "hasteAura", "mark"):
            pass
        if not (lo - 1e-9 <= val <= hi + 1e-9):
            bad.append((r["heroId"], kind, rank, val, lo, hi))
        if len([x for x in r["mods"].split("/") if x]) > 2:
            bad.append((r["heroId"], "mods>2"))
        # X-v5-08：修饰不得与主效果同 ID（否则"同 ID 取强"会退化为叠加）
        if kind in [x for x in r["mods"].split("/") if x]:
            bad.append((r["heroId"], "mod==kind", kind))
        # 修饰必须属于该类型的可修饰池
        if any(x not in TYPE_MODS[r["type"]] for x in r["mods"].split("/") if x):
            bad.append((r["heroId"], "mod_not_in_pool"))
    print("param out of band:", bad[:5], "count", len(bad))
    print("per type combos:", {t: len({r['combo'] for r in out_rows if r['type'] == t}) for t in by_type})
    print("cats:", collections.Counter(r["category"] for r in out_rows))
    print("kinds:", collections.Counter(r["kind"] for r in out_rows).most_common())


if __name__ == "__main__":
    main()
