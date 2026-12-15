(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { q, all, click, button, stored, press, previews, exports, cleanup, paths } = await studioFixture(4);
  const label = (name) => q('[aria-label="' + name + '"]');
  const stage = () => q(".contact-sheet-stage");
  const open = async () => {
    await click(label("拼图"));
    await t.waitFor(() => stage(), "Missing collage workspace");
  };
  const close = () => click(label("关闭拼图窗口"));
  const draft = () => stored().collages?.[0];
  try {
    await open();
    await click(button("随照片", q(".contact-sheet-dialog")));
    await click(label("间隔 12 px"));
    await click(q("#contact-tab-marks"));
    const input = label("整图水印文字");
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(input, "Repair test");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await t.frame();
    await close();
    await t.waitFor(() => draft()?.marks?.[0]?.customValue === "Repair test", "Closing lost pending text");
    // Keep exactly one checked photo for the removal.
    for (const row of all(".photo-check-button").slice(1)) await click(row);
    await click(label("更多照片移除操作"));
    await click(label("移除已选"));
    t.assert(
      q("#remove-title").closest("section").textContent.includes("1 份拼图"),
      "Missing impact information",
    );
    await click(button("确认移除"));
    await t.waitFor(
      () => stored().paths.length === 3 && draft().members[0].photo === null,
      "Deleted member silently shifted to its neighbour",
    );
    await open();
    await t.waitFor(() => q(".draft-unavailable"), "Missing draft was discarded");
    await click(label("全选拼图草稿"));
    await click(q(".draft-shelf footer button"));
    t.assert(
      q(".draft-delivery footer .primary").disabled && !exports.length,
      "Exported an incomplete selection",
    );
    await click(label("返回拼图草稿"));
    await click(q(".draft-open"));
    await click(button("重新选片"));
    await t.waitFor(() => q(".collage-chooser"), "Could not replace missing source");
    await click(button("使用这 3 张"));
    await t.waitFor(() => !q(".draft-unavailable") && draft().members.length === 3, "Draft did not recover");
    t.assert(
      draft().marks[0].customValue === "Repair test" && draft().layout.gap === 12,
      "Replacement lost layout or text",
    );
    await click(button("高清预览此页", q(".contact-sheet-dialog")));
    await t.waitFor(
      () => previews.length === 1 && q(".contact-sheet-preview img"),
      "No proof for repaired page",
    );
    t.assert(
      previews[0].items[0].contactSheet.items.map((item) => item.path).join() === paths.slice(1).join(),
      "Wrong photo after path compaction",
    );
    await press(stage(), "Escape");
    await close();
    await click(q(".photo-open-button"));
    await press(q(".photo-open-button"), "a", { ctrlKey: true });
    await click(label("更多照片移除操作"));
    await click(label("移除已选"));
    await click(button("确认移除"));
    await t.waitFor(() => stored().paths.length === 0 && label("拼图"), "Draft lost with last photo");
    await open();
    await click(q(".draft-open"));
    await click(button("删除此草稿"));
    await click(button("确认删除草稿"));
    await t.waitFor(() => !stored().collages, "Unavailable draft cannot be removed");
    t.assert(!exports.length, "A draft action wrote an output file");
    return {
      fileRemoval: true,
      missingSourceGuard: true,
      repair: true,
      mayDeleteBrokenDraft: true,
      noUnexpectedExports: true,
    };
  } finally {
    cleanup();
  }
})();
