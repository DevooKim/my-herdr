#!/bin/sh
# 한 줄로 "<CPU 사용률 %> <사용 메모리 bytes> <전체 메모리 bytes>"를 출력한다.
# top의 첫 표본은 부팅 이후 평균이라 1초 뒤 두 번째 표본의 idle을 쓴다.
# 사용 메모리는 활성 상태 보기의 "사용된 메모리"와 같은 기준(앱 메모리 + 와이어드 + 압축)으로 계산한다.
cpu=$(top -l 2 -n 0 -s 1 | awk '/^CPU usage/ { idle = $7 } END { sub("%", "", idle); printf "%.0f", 100 - idle }')
total=$(sysctl -n hw.memsize)
used=$(vm_stat | awk '
  /page size of/ { size = $8 }
  /^Anonymous pages/ { anon = $3 }
  /^Pages purgeable/ { purge = $3 }
  /^Pages wired down/ { wired = $4 }
  /^Pages occupied by compressor/ { comp = $5 }
  END { printf "%.0f", (anon - purge + wired + comp) * size }')
echo "$cpu $used $total"
