.PHONY: install lint build test coverage

install:
	npm ci --ignore-scripts

lint:
	npm run lint

build:
	npm run build

test:
	npm test

coverage:
	npm run test:coverage
