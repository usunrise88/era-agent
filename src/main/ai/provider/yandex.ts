/** Yandex AI Studio's chat completions: the folder in the model URI and the tool choices it accepts. */

type RequestBody = Record<string, unknown>

export function toYandexRequestBody(folderId: string) {
  return (body: RequestBody): RequestBody => {
    const model = String(body.model)
    return {
      ...body,
      // A full URI typed by the user is kept.
      model: model.includes('://') ? model : `gpt://${folderId}/${model}`,
      // Yandex accepts `auto` and `none` only.
      ...(body.tool_choice !== undefined && body.tool_choice !== 'none' && { tool_choice: 'auto' })
    }
  }
}
