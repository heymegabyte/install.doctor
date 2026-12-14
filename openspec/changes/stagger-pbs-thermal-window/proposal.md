# Separate workstation verification from guest backups

- On December 14, sda reached 58°C at 02:25 EST while PBS verified Legion and VM 100 alongside the VM 101 backup. Omen verification also overlapped guest work.
- Keep daily captures and immediate verification. Start Omen at 00:05 and Legion at 00:30 with the existing five-minute jitter before 01:00 VM backups. Other machines retain their deterministic schedule.
- Validate the generated calendar for both workstations and an unaffected machine. Check completed captures and enabled timers before updating idle timers. Preserve the prior drop-ins for rollback.
- Monitor SMART and task results through the next backup window. Schedule separation alone cannot prove the drives stay below the thermal threshold.
