# StudentHub monitoring and load-test report

> Replace bracketed values with measurements from one test session. Use dummy
> data only. Do not compare runs with different duration, VUs, paths, or
> instance sizes without noting the difference.

## Run details

- Date/time and timezone: `[YYYY-MM-DD HH:MM TZ]`
- Region / instance sizes: `[region; Server 1; Server 2]`
- Server 1 public base URL: `[http://... or approved HTTPS URL]`
- Test client location/network: `[where k6 ran]`
- k6 version: `[version]`
- Scenario for each API: `2 VUs, 30 seconds, 1 second sleep per iteration`
- Test data: `[dummy data / empty collections]`

## Results

| API | Requests | Throughput (requests/s) | Median latency (ms) | p95 latency (ms) | Failed requests (%) | Checks passed (%) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Student API (`GET /students`) | `[ ]` | `[ ]` | `[ ]` | `[ ]` | `[ ]` | `[ ]` |
| Task API (`GET /tasks`) | `[ ]` | `[ ]` | `[ ]` | `[ ]` | `[ ]` | `[ ]` |

Use the k6 summary fields `http_reqs`, `http_req_duration` (`med`, `p(95)`),
`http_req_failed`, and `checks`. Calculate failed-request percentage as
`http_req_failed rate × 100`.

## Infrastructure snapshot

| Server | CPU (%) | Memory (%) | Root disk (%) | Network RX/TX (bytes/s) | Container health |
| --- | ---: | ---: | ---: | --- | --- |
| Server 1 | `[ ]` | `[ ]` | `[ ]` | `[ ] / [ ]` | `[healthy / issues]` |
| Server 2 | `[ ]` | `[ ]` | `[ ]` | `[ ] / [ ]` | `[healthy / issues]` |

## Observations

- API comparison: `[which had lower latency / higher throughput and possible reason]`
- Errors or unhealthy targets: `[none or details]`
- Resource peaks: `[CPU, memory, disk, network observations]`
- Follow-up actions: `[none or actions]`

## Safety and scope

- Only the read-only collection GET endpoint was tested for each API.
- Maximum concurrency was two virtual users per run; each API was tested
  separately.
- Test ran against `[sandbox / approved environment]` with `[approval or
  reference, if applicable]`.
