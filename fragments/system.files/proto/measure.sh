#!/usr/bin/env bash
# H11: emits the declarations of one entry with tsc 7 (native) and TypeScript 6.0.3 (JS), with and
# without isolatedDeclarations; prints size, Valibot references, TS7056 and wall time.
set -u
cd "$(dirname "$0")"
ROOT=../../..
TSC7=$ROOT/node_modules/.pnpm/typescript@7.0.2/node_modules/typescript/bin/tsc
TSC6=$ROOT/node_modules/.pnpm/typescript@6.0.3/node_modules/typescript/bin/tsc
printf "%-26s %-4s %-4s %6s %8s %8s %7s %6s %s\n" entry tsc iso exit dts_B valibot TS7056 sec errors
for entry in "$@"; do
  for c in 7 6; do
    for iso in false true; do
      out=out/$(basename ${entry%.ts})/$c-$iso; rm -rf "$out"; mkdir -p "$out"
      cat > tsconfig.run.json <<J
{ "extends": "./tsconfig.json", "compilerOptions": { "outDir": "./$out", "isolatedDeclarations": $iso }, "files": ["$entry"] }
J
      bin=$TSC7; [ $c = 6 ] && bin=$TSC6
      s=$(date +%s.%N); log=$(node "$bin" -p tsconfig.run.json 2>&1); e=$?; t=$(echo "$(date +%s.%N) - $s" | bc)
      d=$(find "$out" -name "$(basename "${entry%.ts}").d.ts" | head -1)
      size=0; vb=0; [ -n "$d" ] && size=$(wc -c < "$d") && vb=$(grep -c "valibot\|v\.[A-Z]" "$d")
      n56=$(echo "$log" | grep -c TS7056); nerr=$(echo "$log" | grep -c "error TS")
      codes=$(echo "$log" | grep -o "error TS[0-9]*" | sort | uniq -c | tr -s ' ' | tr '\n' ';')
      printf "%-26s %-4s %-4s %6s %8s %8s %7s %6.2f %s\n" "$(basename $entry)" $c ${iso:0:4} $e $size $vb $n56 $t "$nerr ${codes}"
      echo "$log" > "$out/log.txt"; [ -n "$d" ] && cp "$d" "$out/emitted.d.ts"
    done
  done
done
rm -f tsconfig.run.json
