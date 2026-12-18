package com.jdbctest.server.driver;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.jar.JarFile;

final class DriverPackageInspector {

    private static final int MAX_SERVICE_FILE_BYTES = 64 * 1024;
    private static final int MAX_SERVICE_FILE_LINES = 256;

    private DriverPackageInspector() {
    }

    static Set<String> detectDriverClasses(DriverStorage.StagedDriverPackage staged) {
        Set<String> detected = new LinkedHashSet<>();
        for (DriverStorage.StagedArtifact artifact : staged.artifacts()) {
            try (JarFile jar = new JarFile(artifact.path().toFile(), false)) {
                var entry = jar.getJarEntry("META-INF/services/java.sql.Driver");
                if (entry == null) {
                    continue;
                }
                if (entry.getSize() > MAX_SERVICE_FILE_BYTES) {
                    throw new DriverException(
                        org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
                        "DRIVER_ARTIFACT_INVALID", "Driver service descriptor exceeds size limit");
                }
                try (var input = jar.getInputStream(entry)) {
                    byte[] bytes = input.readNBytes(MAX_SERVICE_FILE_BYTES + 1);
                    if (bytes.length > MAX_SERVICE_FILE_BYTES) {
                        throw new DriverException(
                            org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
                            "DRIVER_ARTIFACT_INVALID",
                            "Driver service descriptor exceeds size limit");
                    }
                    try (var reader = new BufferedReader(
                        new InputStreamReader(new java.io.ByteArrayInputStream(bytes),
                            StandardCharsets.UTF_8))) {
                        int lines = 0;
                        String raw;
                        while ((raw = reader.readLine()) != null) {
                            if (++lines > MAX_SERVICE_FILE_LINES) {
                                throw new DriverException(
                                    org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
                                    "DRIVER_ARTIFACT_INVALID",
                                    "Driver service descriptor exceeds line limit");
                            }
                            int comment = raw.indexOf('#');
                            String trimmed = (comment < 0 ? raw : raw.substring(0, comment)).trim();
                            if (!trimmed.isEmpty()) {
                                detected.add(trimmed);
                            }
                        }
                    }
                }
            } catch (IOException exception) {
                throw new DriverException(org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
                    "DRIVER_ARTIFACT_INVALID", "Unable to inspect driver artifact");
            }
        }
        return detected;
    }

    static String fingerprint(List<DriverStorage.StagedArtifact> items) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            items.stream().map(DriverStorage.StagedArtifact::sha256)
                .sorted(Comparator.naturalOrder())
                .forEach(value -> digest.update((value + "\n").getBytes(StandardCharsets.UTF_8)));
            return HexFormat.of().formatHex(digest.digest());
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }
}
