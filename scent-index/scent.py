"""Space-fragrance catalogue, intent normalisation, and explainable ranking."""

from __future__ import annotations

import csv
import json
import re
from pathlib import Path

DATA = Path(__file__).parent / "data"


def split(value: str) -> list[str]:
    return [item for item in value.split("|") if item]


class Catalogue:
    def __init__(self, root: Path = DATA):
        self.taxonomy = json.loads((root / "taxonomy.json").read_text(encoding="utf-8-sig"))
        self.notes = self.read_csv(root / "notes.csv", ("aliases",))
        self.note_by_id = {item["id"]: item for item in self.notes}
        self.families = list(dict.fromkeys(note["family"] for note in self.notes))
        self.blends = self.read_csv(root / "blends.csv", ("notes", "scenes", "moods", "forms"))
        self.blend_by_id = {item["id"]: item for item in self.blends}
        self.materials = [
            item for item in self.read_csv(root / "scento-materials.csv", ())
            if item.get("name") and item.get("url")
        ]
        self._validate()

    @staticmethod
    def read_csv(path: Path, list_fields: tuple[str, ...]) -> list[dict]:
        with path.open(encoding="utf-8-sig", newline="") as file:
            records = list(csv.DictReader(file))
        for record in records:
            for key in list_fields:
                record[key] = split(record[key])
        return records

    def _validate(self) -> None:
        if len(self.note_by_id) != len(self.notes) or len(self.blend_by_id) != len(self.blends):
            raise ValueError("Duplicate note or blend identifiers")
        for blend in self.blends:
            if any(note not in self.note_by_id for note in blend["notes"]):
                raise ValueError(f"Invalid note in {blend['id']}")
            if any(form not in self.taxonomy["forms"] for form in blend["forms"]):
                raise ValueError(f"Invalid form in {blend['id']}")

    def search(self, query: str = "", family: str = "", limit: int = 16, *,
               source: str = "all", offset: int = 0) -> dict:
        term = query.strip().casefold()
        curated = []
        for item in self.notes:
            text = " ".join([item["name"], item["family"], *item["aliases"], item["description"]])
            if (not family or item["family"] == family) and (not term or term in text.casefold()):
                curated.append({**item, "source": "项目整理"})

        originals = []
        if source == "materials" or (source == "all" and not family and term):
            search_terms = {term}
            if term:
                for note in curated:
                    if term in {note["name"].casefold(), *(alias.casefold() for alias in note["aliases"])}:
                        search_terms.update(alias.casefold() for alias in note["aliases"] if alias.isascii())
            originals = [
                item for item in self.materials
                if not term or any(needle in " ".join(
                    item.get(key, "") or "" for key in ("name", "aliases", "smell")
                ).casefold() for needle in search_terms)
            ]
        materials = [
            {
                "name": item["name"], "family": item.get("material_family", ""),
                "description": item.get("smell", ""), "url": item["url"], "source": "Scento · CC BY 4.0",
                "origin": item.get("origin", ""), "aliases": item.get("aliases", ""),
            }
            for item in originals[offset:offset + limit]
        ]
        return {
            "notes": curated[offset:offset + limit] if source != "materials" else [],
            "materials": materials,
            "count": len(originals) if source == "materials" else len(curated),
        }

    def lookup(self, query: str) -> list[dict]:
        if not query.strip():
            return []
        found = self.search(query, limit=5)
        return [
            {key: item[key] for key in ("id", "name", "family", "description")}
            for item in found["notes"]
        ] or [
            {key: item[key] for key in ("name", "description", "source")}
            for item in found["materials"]
        ]


SCENE_ALIASES = {
    "卧室": ("卧室", "睡前", "床头", "夜里"),
    "书房": ("书房", "自习", "读书", "复习", "读代码", "写代码"),
    "客厅": ("客厅", "沙发", "电视旁"),
    "玄关": ("玄关", "入户", "进门", "门口"),
    "浴室": ("浴室", "卫生间", "洗澡", "洗漱"),
    "会客": ("会客", "客人", "朋友来", "接待"),
    "工作台": ("工作台", "工位", "办公桌", "办公室", "桌边"),
}
GOAL_ALIASES = {
    "安静沉稳": ("安静", "沉静", "沉稳", "静下来", "安稳"),
    "专注清醒": ("专注", "清醒", "提神", "醒一醒", "醒神"),
    "温暖柔和": ("温暖", "暖一点", "包裹", "舒适", "柔暖"),
    "明亮有活力": ("有活力", "明快", "明亮", "轻快"),
    "洁净轻盈": ("干净", "清洁", "洁净", "轻盈", "清爽", "清新"),
    "自然清透": ("清透", "自然", "森林", "像户外", "青绿"),
    "深沉木香": ("深沉", "浓木", "深木"),
}
AFFECT_ALIASES = {
    "疲惫": ("累", "疲惫", "疲劳", "困", "犯困", "没精神"),
    "紧绷": ("紧张", "焦虑", "绷着", "压力", "烦躁", "心烦"),
    "低落": ("低落", "难过", "沮丧", "失落", "伤心"),
    "愉快": ("快乐", "开心", "高兴", "兴奋", "愉快"),
}
AFFECT_GOALS = {
    "疲惫": ("专注清醒", "洁净轻盈"),
    "紧绷": ("安静沉稳", "自然清透"),
    "低落": ("温暖柔和", "明亮有活力"),
    "愉快": ("明亮有活力", "自然清透"),
}
FAMILY_ALIASES = {
    "柑橘": ("柑橘", "橘子味"),
    "木质": ("木质", "木香", "暖木"),
    "花香": ("花香", "花味", "白花"),
    "烟熏": ("烟熏", "烟味", "有烟"),
    "美食调": ("美食调", "甜腻", "烘焙香"),
    "草本": ("草本",), "青绿": ("绿叶感",), "茶香": ("茶香",),
    "树脂": ("树脂", "香脂", "琥珀"), "辛香": ("辛香",), "水生": ("水生",),
    "苔藓": ("苔藓",), "果香": ("果香",), "洁净": ("皂感",),
}
FORM_ALIASES = {
    "藤条扩香": ("藤条扩香", "无火扩香", "藤条"),
    "无火香薰石": ("无火香薰石", "扩香石", "香薰石"),
    "香氛挂片": ("香氛挂片", "挂片", "香片"),
    "空间喷雾": ("空间喷雾", "喷雾", "房间喷雾"),
    "香薰蜡烛": ("香薰蜡烛", "蜡烛"),
    "线香": ("线香", "焚香"),
}
FIELDS = ("scene", "goal", "intensity", "affect")
LIST_FIELDS = ("like_notes", "avoid_notes", "like_families", "avoid_families", "forms", "avoid_forms")
MODES = ("scene", "preference", "context")
NEGATIVE = re.compile(r"不喜欢|不想要|别用|不要|避开|排斥|受不了|过敏|敏感|不接受|不闻")
CLAUSES = re.compile(r"[，。！？；,;!\n]|但是|但我|但想|不过|而是")
OTHER_PERSON = re.compile(r"(朋友|室友|同事|家人|别人|他|她)(?:说|今天|很|挺|有点|也|觉得|比较)")
NO_BURN = re.compile(r"无明火|小孩|婴儿|宠物|猫狗|有猫|有狗|不能点|拒绝明火|不要.{0,4}(燃烧|点火|烟|明火)|不能.{0,3}(烟|明火)|^无烟")
ALLOW_BURN = re.compile(r"可以.{0,4}(点香|点蜡烛|点线香|明火)|接受.{0,4}(线香|蜡烛|明火|烟气)")


def find_aliases(text: str, mapping: dict) -> list[str]:
    return [key for key, aliases in mapping.items() if any(alias in text for alias in aliases)]


def normalize(value: object, catalogue: Catalogue) -> dict:
    value = value if isinstance(value, dict) else {}
    allowed = {
        "scene": catalogue.taxonomy["scenes"], "goal": catalogue.taxonomy["goals"],
        "intensity": catalogue.taxonomy["intensities"], "affect": AFFECT_ALIASES,
        "like_notes": catalogue.note_by_id, "avoid_notes": catalogue.note_by_id,
        "like_families": catalogue.families, "avoid_families": catalogue.families,
        "forms": catalogue.taxonomy["forms"], "avoid_forms": catalogue.taxonomy["forms"],
    }
    output = {}
    for key in FIELDS:
        field = value.get(key)
        output[key] = field if isinstance(field, str) and field in allowed[key] else ""
    for key in LIST_FIELDS:
        fields = value.get(key)
        output[key] = list(dict.fromkeys(
            field for field in fields[:40] if isinstance(field, str) and field in allowed[key]
        )) if isinstance(fields, list) else []
    output["allow_combustion"] = value.get("allow_combustion") is True
    for key, opposite in (("like_notes", "avoid_notes"), ("like_families", "avoid_families"),
                          ("forms", "avoid_forms")):
        output[key] = [item for item in output[key] if item not in output[opposite]]
    return output


def rule_intent(text: str, catalogue: Catalogue) -> dict:
    intent = normalize({}, catalogue)
    text = text.casefold()
    notes = {note["id"]: tuple(alias for alias in (note["name"], *note["aliases"]))
             for note in catalogue.notes}
    for clause in filter(None, (item.strip() for item in CLAUSES.split(text))):
        negative = bool(NEGATIVE.search(clause))
        scenes = find_aliases(clause, SCENE_ALIASES)
        goals = find_aliases(clause, GOAL_ALIASES)
        affects = [
            mood for mood, aliases in AFFECT_ALIASES.items()
            if any(re.search(r"(?<!不)(?<!并非)(?<!没有)(?<!不是)(?:我)?"
                             + re.escape(alias), clause) for alias in aliases)
        ]
        if scenes and not intent["scene"]:
            intent["scene"] = scenes[0]
        if goals and not negative and not intent["goal"]:
            intent["goal"] = goals[0]
        if affects and not OTHER_PERSON.search(clause) and not intent["affect"]:
            intent["affect"] = affects[0]
        for found, positive, excluded in (
            (find_aliases(clause, notes), "like_notes", "avoid_notes"),
            (find_aliases(clause, FAMILY_ALIASES), "like_families", "avoid_families"),
            (find_aliases(clause, FORM_ALIASES), "forms", "avoid_forms"),
        ):
            intent[excluded if negative else positive].extend(found)

    if re.search(r"清淡|淡一点|淡淡|淡香|别浓|不要太浓|不想太浓|不要太重|香味轻|香气轻|若有若无", text):
        intent["intensity"] = "柔和"
    elif re.search(r"浓一点|浓郁|存在感|香气明显", text):
        intent["intensity"] = "明亮"
    elif re.search(r"适中|中等|不过浓", text):
        intent["intensity"] = "适中"

    intent["allow_combustion"] = bool(ALLOW_BURN.search(text) and not NO_BURN.search(text))
    if "无烟" in text or NO_BURN.search(text):
        intent["allow_combustion"] = False
        if "烟熏" not in intent["avoid_families"] and re.search(r"烟味|烟熏|无烟", text):
            intent["avoid_families"].append("烟熏")
    return normalize(intent, catalogue)


def combine_intent(model: object, rules: dict, chosen: object, catalogue: Catalogue) -> dict:
    inferred = normalize(model, catalogue)
    explicit = normalize(chosen, catalogue)
    for field in FIELDS:
        inferred[field] = explicit[field] or rules[field] or inferred[field]
    for field in LIST_FIELDS:
        inferred[field] = list(dict.fromkeys(explicit[field] + rules[field] + inferred[field]))
    inferred["allow_combustion"] = rules["allow_combustion"]
    if isinstance(chosen, dict) and chosen.get("allow_combustion") is False:
        inferred["allow_combustion"] = False
    return normalize(inferred, catalogue)


def affect_state(profile: dict) -> str:
    if not profile["affect"]:
        return "not_selected"
    if profile["goal"] and profile["goal"] not in AFFECT_GOALS[profile["affect"]]:
        return "conflicting_goal"
    return "eligible"


def ranking_signals(catalogue: Catalogue, profile: dict) -> dict:
    available_notes = {item for blend in catalogue.blends for item in blend["notes"]}
    return {
        "explicit_preferences": any(profile[key] for key in ("goal", "intensity", "like_notes", "like_families")),
        "excluded": any(profile[key] for key in ("avoid_notes", "avoid_families", "avoid_forms")),
        "affect_state": affect_state(profile),
        "unavailable_notes": [catalogue.note_by_id[item]["name"]
                              for item in profile["like_notes"] if item not in available_notes],
    }


def candidates(catalogue: Catalogue, profile: dict, mode: str) -> list[dict]:
    ranked = []
    avoid_notes, avoid_families = set(profile["avoid_notes"]), set(profile["avoid_families"])
    for blend in catalogue.blends:
        notes = [catalogue.note_by_id[item] for item in blend["notes"]]
        families = {item["family"] for item in notes}
        if avoid_notes.intersection(blend["notes"]) or avoid_families.intersection(families):
            continue
        available = [
            form for form in blend["forms"]
            if form not in profile["avoid_forms"] and (
                profile["allow_combustion"] or not catalogue.taxonomy["forms"][form]["combustion"]
            )
        ]
        if profile["forms"]:
            available = [form for form in available if form in profile["forms"]]
        if not available:
            continue
        score = 0.0
        reasons = []
        if profile["scene"] in blend["scenes"]:
            score += 3.0
            reasons.append(f"适配{profile['scene']}场景")
        if mode != "scene":
            if profile["goal"] in blend["moods"]:
                score += 3.5
                reasons.append(f"对应「{profile['goal']}」氛围")
            if profile["intensity"] == blend["intensity"]:
                score += 1.4
                reasons.append(f"气味强度偏{blend['intensity']}")
            elif profile["intensity"] == "柔和" and blend["intensity"] == "明亮":
                score -= 2.0
            for note in notes:
                if note["id"] in profile["like_notes"]:
                    score += 4.0
                    reasons.append(f"含偏好的{note['name']}")
            for family in sorted(families.intersection(profile["like_families"])):
                score += 1.6
                reasons.append(f"含{family}方向")
        if mode == "context" and affect_state(profile) == "eligible":
            if any(goal in blend["moods"] for goal in AFFECT_GOALS.get(profile["affect"], ())):
                score += 0.9
                reasons.append(f"当前状态「{profile['affect']}」提供轻量排序信号")
        if not reasons:
            reasons = ["通过已选形式与气味排除条件"]
        ranked.append({
            "id": blend["id"], "name": blend["name"], "notes": notes,
            "families": [note["family"] for note in notes], "forms": available,
            "intensity": blend["intensity"], "reasons": reasons, "score": round(score, 3),
        })
    return ranked


def recommend(catalogue: Catalogue, profile: object, mode: str = "context", limit: int = 3) -> list[dict]:
    if mode not in MODES:
        raise ValueError("未知的排序策略")
    remaining = candidates(catalogue, normalize(profile, catalogue), mode)
    selected = []
    while remaining and len(selected) < limit:
        main_families = {item["families"][0] for item in selected}
        best = max(remaining, key=lambda row: row["score"] - (0.45 if row["families"][0] in main_families else 0))
        selected.append(best)
        remaining.remove(best)
    return selected
