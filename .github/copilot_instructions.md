---
applyTo:
  - all
order: 10
capabilities:
  - project-management
  - code-organization
  - testing
  - python-development
---

# Ironman ML Platform - Development Standards

## Project Principles

### 0. Generic Rules
 - Do not use any hardcoded values in the code, all should be through hte config.toml and defaults.py
 - Do not use fallback logic for predictions. Output a clearn error instead. Do not confuse the user. 
 - Do not create fake values (defaults of any type)



### 1. Backward Compatibility
 - **No backward compatibility required** — Breaking changes are acceptable
 - Refactor freely without maintaining old APIs
 - Update dependencies without version constraints concerns
 - Do not use "fallback" logic, always display a clear Error message instead
 - Do not use hardcoded values. The values shoudl come from config or defaults file.

### 2. Documentation Policy
- **Do not create documents unless explicitly requested**
  - Skip README updates unless asked
  - No auto-generated docs or markdown summaries
  - Keep implementation focused on code, not documentation

### 3. Test Organization
- **All test files must be in the `tests/` folder**
  - Unit tests: `tests/unit/`
  - Integration tests: `tests/integration/`
  - Fixtures: `tests/fixtures/`
  - No test files scattered in root or other locations

### 4. Python Tooling
- **Use uv for all Python operations**
  - `uv run pytest` for running tests
  - `uv run python` for Python scripts
  - `uv add` for adding dependencies
  - `uv lock` before committing

## Code Standards

### Testing
- Keep tests focused and organized by type
- Use pytest with proper fixtures
- Integration tests for API endpoints
- Unit tests for business logic

### Configuration
- We should not have any hardcoded values in the code. All of them sohuld be stored in config files
- Store settings in config hierarchy: environment → config.toml → defaults.py
- Use config_parser for centralized access
- Create typed Settings classes for new config sections

### Caching
- Implement TTL-based caching for external APIs
- Configure cache settings in defaults.py and config_parser.py
- Use background refresh to minimize blocking

## Commands Reference

```bash
# Run all tests
uv run pytest

# Run specific test file
uv run pytest tests/integration/test_api_resources.py -v

# Run tests with coverage
uv run pytest --cov=app

# Add dependency
uv add packagename

# Add dev dependency
uv add --dev packagename
```