plugins {
    kotlin("jvm") version "2.1.0"
    kotlin("plugin.spring") version "2.1.0"
    id("org.springframework.boot") version "3.4.1"
    id("io.spring.dependency-management") version "1.1.7"
    id("org.jlleitschuh.gradle.ktlint") version "12.1.2"
}

group = "com.brello"
version = "0.1.0"

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(21)
    }
}

repositories {
    mavenCentral()
}

ktlint {
    version.set("1.5.0")
}

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-web")
    implementation("org.springframework.boot:spring-boot-starter-jdbc")
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework.boot:spring-boot-starter-websocket")
    implementation("org.liquibase:liquibase-core")
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-ui:2.7.0")
    implementation("com.fasterxml.jackson.module:jackson-module-kotlin")
    implementation("org.jetbrains.kotlin:kotlin-reflect")
    runtimeOnly("org.postgresql:postgresql")

    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testImplementation("org.springframework.security:spring-security-test")
    testImplementation("io.kotest:kotest-runner-junit5:5.9.1")
    testImplementation("io.kotest:kotest-assertions-core:5.9.1")
    testImplementation("org.testcontainers:postgresql:1.20.4")
    testImplementation("org.testcontainers:junit-jupiter:1.20.4")
}

val frontendDir = rootDir.resolve("frontend")
val frontendDist = frontendDir.resolve("dist")

val buildFrontend by tasks.registering(Exec::class) {
    workingDir = frontendDir
    commandLine("sh", "-c", "npm ci && npm run build")
    inputs.files(
        fileTree(frontendDir) {
            include("src/**", "public/**", "index.html", "package.json", "package-lock.json", "vite.config.ts", "tsconfig.json")
        },
    )
    outputs.dir(frontendDist)
    onlyIf { !project.hasProperty("brelloSkipFrontend") }
}

val copyFrontendDist by tasks.registering(Copy::class) {
    from(frontendDist) {
        into("static")
    }
    into(layout.buildDirectory.dir("resources/main"))
    // Чистим static перед копированием, чтобы инкрементальная сборка не копила старые assets.
    doFirst {
        delete(layout.buildDirectory.dir("resources/main/static"))
    }
    dependsOn(buildFrontend)
}

tasks.named("processResources") {
    dependsOn(copyFrontendDist)
}

tasks.withType<Test> {
    useJUnitPlatform()
}

tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinCompile> {
    compilerOptions {
        freeCompilerArgs.add("-Xjsr305=strict")
    }
}
