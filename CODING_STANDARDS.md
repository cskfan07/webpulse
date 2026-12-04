# Coding standards

- Separate feature UI, data access, types, business logic and styles.
- Use descriptive names, short focused functions, typed boundaries and comments explaining non-obvious choices.
- Keep SDK independent of React and backend business logic. Optimization controller never starts/stops monitoring.
- Prefer actual responsibility boundaries over empty folders or needless abstraction.
- Keep shared configuration centralized. Validate inputs and isolate errors.
- Add tests alongside behaviour. Do not report measurements without evidence.
- Keep credentials out of Git, use minimal CORS configuration, and do not cache sensitive data.
- Update project status with each change; use work-specific Git commit messages.
