#!/usr/bin/env python3
"""Package an exact Git revision for import into WeChat DevTools (not upload).

Example, after simulation and both deployments have been verified:
  python tools/package_wechat.py --commit FULL_SHA --output-dir /outside/repo

Optional --verification-json accepts a JSON object with source_commit set to
the same full SHA. Its remaining fields may contain simulation/deployment
evidence. No developer credentials, private configuration or user saves belong
in that file. Only the Python standard library and Git are required.
"""

import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile


PROJECT = "wx-minigame"
ARTIFACT_TYPE = "wechat-devtools-import-project"
PRIVATE_NAMES = {
    "project.private.config.json", "credentials.json", "service-account.json",
    "id_rsa", "id_ed25519", "save.json", "storage.json", "cookies.json",
}
PRIVATE_DIRS = {".git", "node_modules", "__pycache__", "userdata", "user-data", "tests"}
PRIVATE_SUFFIXES = {".pem", ".key", ".p12", ".pfx", ".jks", ".keystore", ".sav", ".log"}
PRIVATE_FIELDS = {
    "authorization", "cookie", "cookies", "password", "private_key",
    "privatekey", "access_token", "refresh_token", "api_key", "apikey",
    "client_secret", "secret_access_key",
}


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8")


def safe_path(name):
    if not isinstance(name, str) or not name or name == "." or "\\" in name or ":" in name or "\x00" in name:
        raise ValueError("非法归档路径")
    path = PurePosixPath(name)
    if path.is_absolute() or path.as_posix() != name or any(part in (".", "..") for part in path.parts):
        raise ValueError("不允许绝对路径、路径穿越或非标准路径：" + name)
    return path


def check_project_path(name):
    path = safe_path(name)
    lower = path.name.lower()
    if (lower in PRIVATE_NAMES or lower.startswith(".env") or lower.startswith("private.")
            or path.suffix.lower() in PRIVATE_SUFFIXES or lower.endswith((".save.json", ".private.json"))
            or any(part.lower() in PRIVATE_DIRS for part in path.parts)):
        raise ValueError("工程中出现私配、密钥、存档或本地杂项，拒绝打包：" + name)


def check_private_content(data, label):
    if re.search(br"-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----", data):
        raise ValueError("发现私钥内容，拒绝打包：" + label)


def check_evidence(value):
    if isinstance(value, dict):
        for key, child in value.items():
            if key.lower().replace("-", "_") in PRIVATE_FIELDS:
                raise ValueError("验收证据含凭据字段，请提供脱敏证据：" + key)
            check_evidence(child)
    elif isinstance(value, list):
        for child in value:
            check_evidence(child)
    elif isinstance(value, str):
        check_private_content(value.encode("utf-8"), "验收证据")
        if re.search(r"[?&](?:access_token|token|sig|x-amz-signature|x-goog-signature)=", value, re.I):
            raise ValueError("验收证据含带凭据的临时链接，请使用公开证据链接")


def git(repo, *args):
    result = subprocess.run(["git", "-C", str(repo), *args], stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, stdin=subprocess.DEVNULL)
    if result.returncode:
        raise RuntimeError("Git 读取失败：" + result.stderr.decode("utf-8", errors="replace").strip()[:1000])
    return result.stdout


def tree_entries(repo, commit, path, recursive=False):
    args = ["ls-tree", "-z", "--full-tree"]
    if recursive:
        args.append("-r")
    entries = []
    for entry in git(repo, *args, commit, "--", path).split(b"\0"):
        if not entry:
            continue
        header, raw_name = entry.split(b"\t", 1)
        mode, kind, object_id = header.decode("ascii").split()
        name = raw_name.decode("utf-8")
        safe_path(name)
        entries.append((name, mode, kind, object_id))
    return entries


def read_tracked_blob(repo, commit, path):
    matches = [entry for entry in tree_entries(repo, commit, path) if entry[0] == path]
    if len(matches) != 1 or matches[0][1] not in ("100644", "100755") or matches[0][2] != "blob":
        raise ValueError("必须是指定提交中的普通文件：" + path)
    return git(repo, "cat-file", "blob", matches[0][3])


def package_sizes(files, subpackages):
    sizes = {"files": len(files), "total_bytes": 0, "main_bytes": 0,
             "subpackages": {item["name"]: 0 for item in subpackages}}
    for entry in files:
        size = entry["bytes"]
        sizes["total_bytes"] += size
        if entry["package"] == "main":
            sizes["main_bytes"] += size
        else:
            sizes["subpackages"][entry["package"]] += size
    return sizes


def copy_exclusively(source, destination):
    # Never overwrite an earlier package or receipt, including in a concurrent run.
    with destination.open("xb") as target:
        try:
            with source.open("rb") as original:
                shutil.copyfileobj(original, target)
        except BaseException:
            target.close()
            destination.unlink(missing_ok=True)
            raise


def main():
    parser = argparse.ArgumentParser(description="按指定 Git 提交制作微信开发者工具可导入工程包；不执行官方编译或上传。")
    parser.add_argument("--commit", required=True, help="受测并已部署的 Git 提交")
    parser.add_argument("--output-dir", required=True, type=Path, help="仓库外的输出目录")
    parser.add_argument("--verification-json", type=Path, help="脱敏验收 JSON；顶层 source_commit 必须等于完整提交 SHA")
    args = parser.parse_args()
    repo = Path(git(Path(__file__).resolve().parents[1], "rev-parse", "--show-toplevel").decode().strip()).resolve()
    output = args.output_dir.expanduser().resolve()
    if output == repo or repo in output.parents:
        raise ValueError("输出目录必须位于 Git 仓库之外")
    if git(repo, "status", "--porcelain=v1", "-z", "--untracked-files=no"):
        raise ValueError("工作树有 tracked 修改或暂存改动；请先完成提交，再制作受测版本工程包")
    commit = git(repo, "rev-parse", "--verify", "--end-of-options", args.commit + "^{commit}").decode().strip()
    root_tree = git(repo, "rev-parse", commit + "^{tree}").decode().strip()
    wx_entry = tree_entries(repo, commit, PROJECT)
    if len(wx_entry) != 1 or wx_entry[0][0] != PROJECT or wx_entry[0][2] != "tree":
        raise ValueError("指定提交中没有 wx-minigame 工程目录")
    wx_tree = wx_entry[0][3]
    source_files = {}
    modes = {}
    blobs = {}
    for name, mode, kind, object_id in tree_entries(repo, commit, PROJECT, recursive=True):
        if not name.startswith(PROJECT + "/") or kind != "blob" or mode not in ("100644", "100755"):
            raise ValueError("不允许符号链接、子模块或特殊文件：" + name)
        check_project_path(name)
        data = git(repo, "cat-file", "blob", object_id)
        check_private_content(data, name)
        source_files[name] = data
        modes[name] = mode
        blobs[name] = object_id
    if not source_files:
        raise ValueError("工程目录为空")
    for required in ("game.js", "game.json", "project.config.json"):
        if PROJECT + "/" + required not in source_files:
            raise ValueError("工程缺少入口或配置：" + required)
    project = json.loads(source_files[PROJECT + "/project.config.json"])
    game = json.loads(source_files[PROJECT + "/game.json"])
    if project.get("compileType") != "game":
        raise ValueError("compileType 必须为 game")
    subpackages = game.get("subpackages", [])
    if not isinstance(subpackages, list):
        raise ValueError("subpackages 必须为数组")
    seen_names, seen_roots = set(), []
    for item in subpackages:
        name, raw_root = item.get("name"), item.get("root")
        if not isinstance(name, str) or not name or name == "main" or name in seen_names:
            raise ValueError("子包名称为空、重复或与 main 冲突")
        if not isinstance(raw_root, str):
            raise ValueError("子包 root 缺失")
        root = str(safe_path(raw_root.rstrip("/"))) + "/"
        if any(root.startswith(other) or other.startswith(root) for other in seen_roots):
            raise ValueError("子包目录重叠")
        if PROJECT + "/" + root + "game.js" not in source_files:
            raise ValueError("子包缺少 game.js：" + name)
        item["root"] = root
        seen_names.add(name)
        seen_roots.append(root)
    pack_options = project.get("packOptions", {})
    if pack_options.get("include"):
        raise ValueError("存在非空 packOptions.include，需要先明确其与 ignore 的优先级，拒绝估算包体")
    ignore_rules = pack_options.get("ignore", [])
    if not isinstance(ignore_rules, list):
        raise ValueError("packOptions.ignore 必须为数组")
    normalized_rules = []
    for rule in ignore_rules:
        kind, value = rule.get("type"), rule.get("value")
        if kind not in ("file", "folder") or not isinstance(value, str):
            raise ValueError("当前脚本仅明确支持 file / folder 类型的 ignore；拒绝忽略未知规则")
        normalized_rules.append((kind, str(safe_path(value.rstrip("/") if kind == "folder" else value))))
    file_manifest = []
    for name in sorted(source_files):
        relative = name[len(PROJECT) + 1:]
        matches = [index for index, (kind, value) in enumerate(normalized_rules)
                   if relative == value or (kind == "folder" and relative.startswith(value + "/"))]
        package = next((item["name"] for item in subpackages if relative.startswith(item["root"])), "main")
        file_manifest.append({"path": name, "git_blob": blobs[name], "git_mode": modes[name],
                              "sha256": sha256(source_files[name]), "bytes": len(source_files[name]),
                              "package": package, "excluded_by_pack_config": bool(matches), "ignore_rule_indexes": matches})
    release_bytes = read_tracked_blob(repo, commit, "release.json")
    release = json.loads(release_bytes)
    version = release.get("version", "")
    if not isinstance(version, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+-]{0,63}", version):
        raise ValueError("release.json 的 version 不能用于安全文件名")
    release_hashes = release.get("sha256")
    if not isinstance(release_hashes, dict) or not release_hashes:
        raise ValueError("release.json 缺少非空 sha256 清单")
    release_checks = []
    for path, expected in sorted(release_hashes.items()):
        safe_path(path)
        if not isinstance(expected, str) or not re.fullmatch(r"[0-9a-fA-F]{64}", expected):
            raise ValueError("release.json 中 SHA256 无效：" + path)
        actual = sha256(source_files[path] if path in source_files else read_tracked_blob(repo, commit, path))
        if actual != expected.lower():
            raise ValueError("release.json 哈希与指定提交不一致：" + path)
        release_checks.append({"path": path, "sha256": actual, "verified": True})
    verification = None
    verification_hash = None
    if args.verification_json:
        if args.verification_json.stat().st_size > 2 * 1024 * 1024:
            raise ValueError("验收证据 JSON 超过 2 MiB，请提供精简的脱敏记录")
        evidence_bytes = args.verification_json.read_bytes()
        verification = json.loads(evidence_bytes)
        if not isinstance(verification, dict) or verification.get("source_commit") != commit:
            raise ValueError("验收证据顶层 source_commit 必须等于本次打包的完整提交 SHA")
        check_evidence(verification)
        verification_hash = sha256(evidence_bytes)
    generated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    size_note = "源文件字节量；按配置排除后的数值不是微信官方编译上传体积。ZIP 保留全部 Git 工程文件，由开发者工具应用既有 packOptions。"
    manifest = {
        "schema_version": 1, "artifact_type": ARTIFACT_TYPE, "source_commit": commit,
        "project_path": PROJECT, "file_count": len(file_manifest), "files": file_manifest,
        "pack_options": pack_options,
        "ignore_matches": [{"index": i, "rule": rule,
                            "paths": [entry["path"] for entry in file_manifest if i in entry["ignore_rule_indexes"]]}
                           for i, rule in enumerate(ignore_rules)],
        "source_sizes": package_sizes(file_manifest, subpackages),
        "after_config_ignore_sizes": package_sizes([entry for entry in file_manifest if not entry["excluded_by_pack_config"]], subpackages),
        "size_note": size_note, "release_file_sha256": sha256(release_bytes), "release_hash_checks": release_checks,
    }
    provenance = {
        "schema_version": 1, "artifact_type": ARTIFACT_TYPE, "generated_at_utc": generated_at,
        "source_commit": commit, "root_tree": root_tree, "wechat_tree": wx_tree,
        "version": version, "build_id": release.get("build_id"), "appid": project.get("appid"),
        "lib_version": project.get("libVersion"), "official_compiled": False, "official_uploaded": False,
        "verification_input_sha256": verification_hash, "verification": verification,
    }
    readme = f"""# 星星小园：微信开发者工具可导入工程包

版本：{version}  
源码提交：{commit}  
微信目录 tree：{wx_tree}

解压后，在微信开发者工具中导入 `wx-minigame/`。保留原 AppID、基础库与分包配置。
这是原生 JavaScript / Canvas 小游戏工程，不需要 Cocos 构建。

本包从上述 Git 提交逐文件读取，保留原始字节、文件路径和 packOptions；排除规则对应的源文件仍保留，由开发者工具按原配置处理。
`manifest.json` 记录文件哈希、资源归属及排除映射；`provenance.json` 记录源码与附带的仿真、部署证据。
`release.json` 中的文件哈希已对同一提交校验；`files.sha256` 可用于复核工程文件和 release.json。

本包尚未经过微信官方编译、预览或上传，不是官方体验版或预览码。生成官方预览需可调用、已授权的微信开发者工具或 CI 身份。
仿真测试不能替代微信真机的相册授权、实际音频、前后台恢复与同包存档验收。
{size_note}
"""
    archive_files = dict(source_files)
    archive_files.update({"release.json": release_bytes, "manifest.json": json_bytes(manifest),
                          "provenance.json": json_bytes(provenance), "README.zh-CN.md": readme.encode("utf-8")})
    archive_files["files.sha256"] = ("".join(f"{sha256(data)}  {name}\n" for name, data in sorted({**source_files, "release.json": release_bytes}.items()))).encode("utf-8")
    stem = f"star-garden-wechat-import-v{version}-{commit[:12]}"
    package_path, receipt_path = output / (stem + ".zip"), output / (stem + ".receipt.json")
    if package_path.exists() or receipt_path.exists():
        raise FileExistsError("输出包或回执已存在；请使用新的输出目录，避免覆盖已有交付")
    output.mkdir(parents=True, exist_ok=True)
    source_time = datetime.fromtimestamp(int(git(repo, "show", "-s", "--format=%ct", commit).decode().strip()), timezone.utc)
    zip_time = source_time.timetuple()[:6] if 1980 <= source_time.year <= 2107 else (1980, 1, 1, 0, 0, 0)
    with tempfile.TemporaryDirectory(prefix=".wechat-package-", dir=output) as temporary:
        temp_zip, temp_receipt = Path(temporary) / "package.zip", Path(temporary) / "receipt.json"
        with zipfile.ZipFile(temp_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
            for name, data in sorted(archive_files.items()):
                safe_path(name)
                info = zipfile.ZipInfo(name, date_time=zip_time)
                info.create_system = 3
                info.external_attr = int(modes.get(name, "100644"), 8) << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        with zipfile.ZipFile(temp_zip) as archive:
            names = archive.namelist()
            if len(names) != len(set(names)) or set(names) != set(archive_files):
                raise ValueError("ZIP 文件集合不一致")
            for name in names:
                safe_path(name)
                if archive.read(name) != archive_files[name]:
                    raise ValueError("ZIP 重读校验失败：" + name)
        receipt = {
            "artifact_type": ARTIFACT_TYPE, "source_commit": commit, "wechat_tree": wx_tree,
            "generated_at_utc": generated_at, "zip_file": package_path.name,
            "zip_sha256": sha256(temp_zip.read_bytes()), "zip_bytes": temp_zip.stat().st_size,
            "project_files": len(source_files), "archive_entries": len(archive_files),
            "zip_roundtrip_verified": True, "release_hashes_verified": True,
            "official_compiled": False, "official_uploaded": False,
            "verification_attached": verification is not None,
        }
        temp_receipt.write_bytes(json_bytes(receipt))
        copy_exclusively(temp_zip, package_path)
        try:
            copy_exclusively(temp_receipt, receipt_path)
        except BaseException:
            package_path.unlink(missing_ok=True)
            raise
    print(json.dumps({"package": str(package_path), "receipt": str(receipt_path), **receipt}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("微信工程包制作失败：" + str(error), file=sys.stderr)
        sys.exit(1)
