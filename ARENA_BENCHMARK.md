# Coding Arena measurements · 21–22 December 2026

## Follow-up · 22 December

The hosted preflight totals 15 public and 73 hidden cases. Digit cancellations and Mirror repairs each have 1+4, the other 13 have 1+5. This explains 1/1 in the hosted UI. Local originals have 45 public and 105 hidden cases. The [review procedure](CODING_ARENA_DEPLOYMENT.md) prepares separate drafts. Import and duplicate rejection passed in disposable SQL. No published row was replaced.

Local WSL Shift ledger, existing host caches, milliseconds. First and repeat are the same visible sample. Each used a new sandbox. The third probe used a hidden boundary input. All 15 expected outputs matched. Columns after repeat are repeat-only unless labeled otherwise.

|Language|First|Repeat|21 Dec repeat|Create|Startup + compiler|Execution + exit|Third total|
|---|---:|---:|---:|---:|---:|---:|---:|
|C|1368|1006|778|128|633|149|1063|
|C++|1384|1163|673|112|769|171|1207|
|Java|4627|4244|3250|107|3487|546|4120|
|Python|809|692|681|106|358|153|692|
|JavaScript|948|792|634|94|283|324|799|

All repeat times were slower on this run. The Java startup and compiler interval alone took 3.49 seconds. This run does not isolate compiler initialization from startup. See the earlier wrapper instrumentation below. No image, compiler, reference, registry, container, test-count or resource-limit changes. Sample size and host conditions do not support a speedup claim.

Chrome → local SQL → WSL runsc, JavaScript, milliseconds. Admission is included in click to ID. The fixture claims immediately. Queue contention and actual daemon poll latency remain unknown.

|Action|Click to ID|Admission|Claim|Grade|21 Dec grade|Persist|Sync|
|---|---:|---:|---:|---:|---:|---:|---:|
|Run|57|3|3|14912|16095|2|840|
|Custom|47|4|3|2320|2528|2|820|
|Wrong answer|60|2|3|11480|13380|2|824|
|Compilation error|56|3|3|1890|2181|2|1329|
|Runtime error|62|4|4|11199|13035|2|822|
|Time limit|55|2|4|49979|55602|2|822|
|Accepted|51|2|3|11961|13061|3|1357|

Run took longer than Submit in this single pair. Grading includes helper launch, sandbox verification and per-case setup. The 49.98-second timeout path accumulates repeated isolated cases. The measurements do not establish hosted latency. Background library/history refresh now waits for visibility after the initial sync. Challenge polls slow down in hidden tabs. The owner snapshot showed zero pending jobs at one instant only.

## Earlier baseline

The WSL Ubuntu 24.04 judge used the installed placement-arena:local image ID with runsc. Timings below are milliseconds. No hosted worker, Supabase or provider credentials were used. These are single-host observations, not service-level targets.

## Shift ledger before and after

The first request is a first-in-series measurement with the existing image and host cache. Each case uses a newly created sandbox. The repeat uses the identical first public sample. Host caches were not purged. The third run used a hidden input that changed during case expansion and is excluded from direct comparisons. A small sample cannot establish a speedup for unchanged compilers.

|Language|First before|Repeat before|First after|Repeat after|Repeat before to execution marker|Repeat after to marker|
|---|---:|---:|---:|---:|---:|---:|
|C|1738|887|1133|778|675|664|
|C++|812|788|816|673|648|571|
|Java|4456|4074|3899|3250|3560|2848|
|Python|607|614|612|681|399|409|
|JavaScript|803|701|787|634|379|346|

Only the Java compiler JVM received a startup tuning option, `-J-XX:TieredStopAtLevel=1`. Repeat Java wall time fell by 824 ms (20.2%) in this pair. Python was 67 ms slower. The runtime, limits, filesystem, PID and network controls were unchanged. Repeated compilation per case remains expensive. No student runtime state, compiler output or writable directory is reused. Three public cases and ten submission cases entail more work than one and six.

## Instrumented phases

`tests/arena-stages.mjs` uses a fixed fixture and adds an observation marker at wrapper entry. Attach includes the Docker client and gVisor startup. Compile includes compiler process initialization. The starter column measures compiling the registry starter separately, a workload comparison rather than pure initialization time. The first output is measured from the compiler completion marker and is part of execution. Do not add it a second time. The totals in the previous table also include staging, inspection and removal.

|Language|Docker create|Attach to wrapper|Starter compile|Reference compile|First output|Execution to exit|
|---|---:|---:|---:|---:|---:|---:|
|C|81|140|510|345|76|125|
|C++|84|136|1687|374|9|55|
|Java|78|147|2703|3064|410|536|
|Python|77|146|153|201|27|137|
|JavaScript|128|133|269|128|127|233|

## Chrome, local SQL and real WSL judge

The Chrome test used a synthetic student and intercepted PostgREST backed by PGlite. The claim followed admission immediately. Grading includes launching the WSL helper, checking the receipt and running JavaScript under gVisor. The admission measurement is inside click-to-ID. Sync includes the ownership assertions and the wait for the rendered verdict.

|Action|Click to ID|Local admission|Claim and running|Grade|Persist|Sync|
|---|---:|---:|---:|---:|---:|---:|
|Public samples|56|5|3|16095|2|879|
|Custom|48|4|3|2528|2|330|
|Wrong answer|55|3|3|13380|2|831|
|Compilation error|56|3|3|2181|2|841|
|Runtime error|55|2|3|13035|2|820|
|Time limit|54|3|3|55602|2|853|
|Accepted|56|3|5|13061|4|842|

The queue fixture also filled three slots, rejected a fourth, checked two leases and verified recovery. Those checks do not measure a hosted backlog. Idle polling changed from 2000 to 850 ms and foreground result polling from 1800 to 900 ms. Background result polling uses 4500 ms. These are configured intervals and may increase database demand. History and library load concurrently. The redundant library refresh immediately after enqueue was removed. Phase writes are optional, lease-bound and contain no case data. Short phases can fall between polls. Measure database demand on staging before wider rollout. Actual hosted transport, admission, queue residence, poll delay, isolated compiler initialization and sustained load percentiles remain unmeasured. These numbers cannot attribute the original hosted delay to a subscription tier.

## Bank review

Each of the 15 repository statements specifies one integer output, an array of 1–100 values in −100…100 or 1–100 decimal digits. Every document now has three public and seven private cases. Mirror repairs and Digit cancellations previously had one plus four, the other thirteen one plus five. The legacy view reported the actual case counts. Runs select the entire public array. Submission adds the hidden array. Public results include input, expected and actual output, diagnostics and verdict. Private results are reduced to counts and an overall verdict.

|Problem|Coverage reviewed|
|---|---|
|Shift ledger|Per-item offset, zero, signs and size boundary|
|Above the gate|Strict comparison to first reading, ties|
|Alternating tolls|Odd/even length and sign reversal|
|Last beacon|Zero-based index and last tied maximum|
|Mirror repairs|Leading zeros, centre digit, unmatched pairs|
|Repeat receipts|All equal, multiple groups, pair multiplicity|
|Lower dispatch median|Even lengths, lower middle, negative values and CRLF probe|
|Reserve battery|Minimum prefix versus final balance|
|Badge streak|Contiguous versus gapped increases and equal resets|
|Queue crossings|Strict inversions and tied pairs|
|Digit cancellations|Cascading cancellations, leading zeros and maximum length|
|Balanced cargo|Repeated prefix, entire-array balance and no solution|
|Quiet transmitter|Empty selection, negative values and adjacency|
|Distinct window|Repeated symbols and moving left boundary|
|Promotion ladder|Gapped increase, duplicates and strictness|

The independent expected-output checks passed for all 150 inputs. The Linux suite also ran all 75 reference implementations on all ten inputs, including maximum-length cases. This exercises the published constraints, not large-scale algorithm performance. Hosted edits or extra problems were not inspected. Use **Copy as new draft** in Arena administration for existing titles, review cases against the local seed, run reference checks on the active image, publish under a distinct name and attach the new title to a reviewed simulation version. Keep earlier problem IDs and active revisions intact. Never import the seed over a published library.
