#!/bin/bash
# После правки файла агентом: краткая запись в ai_docs/changelog/ и обновление README-индекса.
# Событие: afterFileEdit (не Tab — для Tab есть afterTabFileEdit).

CHANGELOG_DIR="ai_docs/changelog"
TIME_STR=$(date "+%Y-%m-%d %H:%M:%S")
DATE_STR=$(date "+%Y-%m-%d")
DAY_FILE="$CHANGELOG_DIR/${DATE_STR}.md"
INPUT=$(cat)

mkdir -p "$CHANGELOG_DIR"

FILE_PATH=$(echo "$INPUT" | jq -r '.file_path // empty' 2>/dev/null || true)

if [[ -z "$FILE_PATH" ]]; then
  exit 0
fi

# Путь относительно корня проекта (хук запускается из корня)
PWD_ESC=$(pwd)
if [[ "$FILE_PATH" == "$PWD_ESC"/* ]]; then
  REL="${FILE_PATH#$PWD_ESC/}"
else
  REL="$FILE_PATH"
fi

# Пропускаем сами changelog и прочий шум в ai_docs/changelog (на случай правок README)
if [[ "$REL" == ai_docs/changelog/* ]]; then
  exit 0
fi

NUM_EDITS=$(echo "$INPUT" | jq '(.edits // []) | length' 2>/dev/null || echo 0)

# Краткое описание каждого hunk (по old_string / new_string из хука)
DESC_LINES=$(echo "$INPUT" | jq -r '
  def trunc(s; max):
    if (s == null) then ""
    elif s == "" then ""
    else
      (s | gsub("\n"; " ") | gsub("`"; "") | gsub("\\|"; "/")
         | if length > max then .[0:max] + "…" else . end)
    end;
  (.edits // []) |
  if length == 0 then
    "- (пустой список правок)"
  else
    to_entries[] |
    "- **#" + (.key + 1 | tostring) + "** " + (
      if .value.old_string == "" and (.value.new_string | length) > 0 then
        "вставка: " + trunc(.value.new_string; 280)
      elif .value.new_string == "" and (.value.old_string | length) > 0 then
        "удаление: " + trunc(.value.old_string; 280)
      elif .value.old_string == "" and .value.new_string == "" then
        "(пустой hunk)"
      else
        "замена — было: " + trunc(.value.old_string; 140) + " — стало: " + trunc(.value.new_string; 140)
      end
    )
  end
' 2>/dev/null || echo "- (не удалось разобрать правки)")

{
  echo ""
  echo "### ${TIME_STR} — \`${REL}\`"
  echo ""
  echo "- Правок (hunks): ${NUM_EDITS}"
  echo ""
  echo "$DESC_LINES"
  echo ""
} >> "$DAY_FILE"

regenerate_changelog_readme() {
  local readme="$CHANGELOG_DIR/README.md"
  {
    cat <<'EOF'
# Changelog (агент)

Краткие записи **изменений в коде проекта**, внесённых агентом Cursor. Данные попадают сюда через хук `afterFileEdit` (скрипт `.cursor/hooks/log-changelog.sh`).

- Один файл на календарный день: `YYYY-MM-DD.md`.
- В индексе ниже — ссылки, число блоков `###` (отдельных событий правки) и короткое превью первой записи дня.

## Индекс файлов

| День | Файл | Событий | Превью (первая запись дня) |
|------|------|---------|----------------------------|
EOF
    local f base day count preview
    while IFS= read -r f; do
      [[ -z "$f" || ! -f "$f" ]] && continue
      base=$(basename "$f")
      day="${base%.md}"
      count=$(awk '/^### / { c++ } END { print c+0 }' "$f")
      preview=$(grep -m1 '^### ' "$f" 2>/dev/null | sed 's/^###[[:space:]]*//' | head -c 90 | tr '\n' ' ' | tr '|' '/' | sed 's/[[:space:]]*$//')
      [[ -z "$preview" ]] && preview="—"
      echo "| ${day} | [${base}](${base}) | ${count} | ${preview} |"
    done < <(find "$CHANGELOG_DIR" -maxdepth 1 -name '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9].md' 2>/dev/null | sort -r)
  } > "$readme"
}

regenerate_changelog_readme
exit 0
