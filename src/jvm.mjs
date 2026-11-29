export function recommendJvmFlags({ ramGb = 8, javaVersion = 21 } = {}) {
  const safeContainerGb = Math.max(2, Math.min(256, Number(ramGb) || 8));
  const heapGb = safeContainerGb <= 2
    ? 1.5
    : safeContainerGb <= 4
      ? Math.max(2, safeContainerGb - 1)
      : Math.max(2, Math.floor(safeContainerGb * 0.75));
  const heapMb = Math.round(heapGb * 1024);
  const memArg = Number.isInteger(heapGb) ? `-Xms${heapGb}G -Xmx${heapGb}G` : `-Xms${heapMb}M -Xmx${heapMb}M`;

  const jVer = Number(javaVersion) || 21;
  const gcFlags = jVer >= 21
    ? '-XX:+UseZGC -XX:+ZGenerational -XX:+AlwaysPreTouch'
    : '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40';

  const command = `java ${memArg} ${gcFlags} -Dlog4j2.formatMsgNoLookups=true -jar server.jar --nogui`;
  return {
    containerRamGb: safeContainerGb,
    recommendedHeapGb: heapGb,
    headroomGb: Math.round((safeContainerGb - heapGb) * 10) / 10,
    javaVersion: jVer,
    gcProfile: jVer >= 21 ? 'Generational ZGC (Java 21+)' : 'Aikar G1GC (Java <=20)',
    command,
  };
}
