package com.lemo67.app

/** 登录期间只保留公开目录的选项，不保存账号或旧表单。两条入柜路径都使用同一预填逻辑。 */
internal class KitSelection(kit: KitEntry) : java.io.Serializable {
    private val name = kit.name.take(60)
    private val brand = kit.brand
    private val jan = kit.jan

    fun prefill(form: ShelfForm): ShelfForm {
        require(form.isNew)
        return form.copy(name = name, brand = brand, releaseJan = jan)
    }
}
