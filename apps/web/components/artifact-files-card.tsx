"use client";

import type { MvpArtifactFile } from "../lib/types";

export function ArtifactFilesCard({
  taskId,
  artifacts,
  getDownloadUrl,
}: {
  taskId: string;
  artifacts: MvpArtifactFile[];
  getDownloadUrl: (taskId: string, artifactName: MvpArtifactFile["name"]) => string;
}) {
  return (
    <div className="card stack">
      <h2 className="section-title">Artifacts</h2>
      {artifacts.length === 0 ? <div className="muted">暂无 artifact 文件。</div> : null}
      {artifacts.map((artifact) => (
        <div key={artifact.name} className="artifact-row">
          <div>
            <strong>{artifact.name}</strong>
            <div className="muted">
              {artifact.exists ? "文件已落地" : "数据库存在，文件未找到"}
              {artifact.updatedAt ? ` | ${new Date(artifact.updatedAt).toLocaleString()}` : ""}
            </div>
          </div>
          {artifact.exists ? (
            <a className="button ghost" href={getDownloadUrl(taskId, artifact.name)} target="_blank" rel="noreferrer">
              查看 / 下载
            </a>
          ) : null}
        </div>
      ))}
    </div>
  );
}
