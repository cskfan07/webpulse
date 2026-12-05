
## Compact recovery feedback

- Fixed explicit 18px sync icon bounds and inline layout for product, saved and account feedback.
- Acknowledged bag recovery clears the old success banner and emits one global top-right status toast per confirmed replay. The toast dismisses after four seconds or manually and is not recreated by route or probe updates.
- Pending, conflict, expiration, paused and failed recovery notices remain available. No changes to the recovery protocol, checkout safeguards or optimization switch.
- Browser acceptance checks verify compact icon dimensions, confirmed toast, disappearance and absence of the old recovery banner. Full browser execution remains required on the target machine.
