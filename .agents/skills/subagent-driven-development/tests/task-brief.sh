#!/usr/bin/env bash
# Run with bash. Use the actual extractor and compare its whole output.
set -euo pipefail
extract="$(cd "$(dirname "$0")/../scripts" && pwd)/task-brief"
dir=$(mktemp -d)
trap 'rm -f "$dir"/{plan,expected,brief}; rmdir "$dir"' EXIT
cd "$dir"

check() {
  bash "$extract" plan "$1" brief >/dev/null
  diff -u expected brief
}

for heading in '全局约束' 'Global Constraints'; do
  printf '## %s\n' "$heading" > expected
  cat >> expected <<'END'
- Keep the public API.
### Details
```md
## Example
### Task 9
```

END
  cat > plan <<'END'
# Plan
```md
## Global Constraints
Ignore this example.
```
END
  cat expected >> plan
  cat >> plan <<'END'
## Review Focus
Not part of the brief.
### Task 6
Other task.
### Task 6b
Target.
#### Task 6b.1
Nested step.
### Task 7
Next task.
END
  printf '### Task 6b\nTarget.\n#### Task 6b.1\nNested step.\n' >> expected
  check 6b
done

# The first task can immediately follow the constraints.
printf '## 全局约束\nKeep API\n### Task 1：设计\nOne\n### Task 2：实现\nTwo\n' > plan
printf '## 全局约束\nKeep API\n### Task 2：实现\nTwo\n' > expected
check 2

# Old plans and examples in fenced code stay isolated.
printf '# Plan\n### Task 1\nFirst\n## 全局约束\nLocal only\n## Task 2\nSecond\n' > plan
printf '## Task 2\nSecond\n' > expected
check 2

# Fenced headings cannot supply constraints or start a task.
cat > plan <<'END'
~~~~
## 全局约束
### Task 1
~~~
### Task 1
~~~~
### Task 1
Real
END
printf '### Task 1\nReal\n' > expected
check 1

# A valid constraints section on its own must not make a missing task succeed.
printf '## Global Constraints\nScope\n### Task 1\nOnly\n' > plan
status=0
bash "$extract" plan 2 brief 2>/dev/null || status=$?
[ "$status" = 3 ] && [ ! -s brief ] || exit 1
printf '```\n### Task 2\n' >> plan
status=0
bash "$extract" plan 1 brief 2>/dev/null || status=$?
[ "$status" = 4 ] && [ ! -e brief ] || exit 1
echo 'task-brief checks passed'
