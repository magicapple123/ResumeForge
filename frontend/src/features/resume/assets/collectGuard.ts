// SPDX-License-Identifier: Apache-2.0
/**
 * 中栏右键「收藏这条要点」的宿主入口守卫（ISSUE-008 P0 防丢草稿）。
 *
 * 工作台正文/版式有未保存修改时只提示、不发收藏请求；没有选中路径时静默忽略。
 */
export interface CollectAssetRequest {
  path: string | null | undefined;
  dirty: boolean;
  onBlocked: () => void;
  onCollect: (path: string) => void | Promise<void>;
}

export function requestCollectAsset({
  path,
  dirty,
  onBlocked,
  onCollect,
}: CollectAssetRequest): boolean {
  if (!path) return false;
  if (dirty) {
    onBlocked();
    return false;
  }
  void onCollect(path);
  return true;
}
