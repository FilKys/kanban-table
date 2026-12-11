# Stage 1: build frontend page
FROM node:22-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: build backend bootJar (frontend dist already built in stage 1)
FROM gradle:8.11.1-jdk21 AS backend-build
WORKDIR /app
COPY . .
COPY --from=frontend-build /app/frontend/dist /app/frontend/dist
RUN gradle bootJar -PbrelloSkipFrontend --no-daemon

# Stage 3: runtime image
FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=backend-build /app/backend/build/libs/*.jar app.jar
ENTRYPOINT ["java", "-jar", "app.jar"]
