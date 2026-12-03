<template>
  <div
    id="bottomBar"
    style="border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity))"
    :style="`min-height: ${props.height}px; overflow: hidden`"
  >
    <!-- The strip is also the bar's resize handle; see Editor.vue for the drag it starts. -->
    <div class="d-flex justify-space-between bg-appbar" data-resize-handle="vertical">
      <v-tabs
        :model-value="appStore.bottomBarTab"
        bg-color="appbar"
        :show-arrows="false"
        height="36"
        :hide-slider="props.height === 36"
      >
        <v-tab v-for="(tab, index) in tabs" :key="index" :value="`tab-${tab.id}`" @click="onTab(`tab-${tab.id}`)">
          <template #default>
            <v-icon small class="mr-3">{{ tab.icon }}</v-icon> {{ $t(tab.title) }}</template
          >
          <template v-if="'count' in tab && tab.count() > 0" #append>{{ tab.count() }}</template>
        </v-tab>
      </v-tabs>
      <div class="bg-appbar d-flex align-center">
        <span id="bottomBarHelp" class="d-flex">
          <HelpTip :topic="activeHelpTopic" location="top left" size="small" density="comfortable" align="center" />
        </span>
        <v-btn
          color="appbar"
          density="compact"
          :icon="'mdi-window-minimize'"
          @click="appStore.bottomBarOpen = !appStore.bottomBarOpen"
        ></v-btn>
      </div>
    </div>
    <v-window v-model="appStore.bottomBarTab" disabled class="text-body-2" :style="`height: ${props.height - 36}px`">
      <v-window-item
        :value="'tab-nodes'"
        :style="`height: ${props.height - 36}px`"
        :transition="false"
        :reverse-transition="false"
        @touchstart.stop
      >
        <div class="border-b border-t">
          <v-btn
            v-tooltip="{ text: $t('common.addUsingDialog'), location: 'bottom', openOnClick: !deviceHasHover }"
            size="small"
            variant="flat"
            color="secondary"
            :rounded="0"
            @click.stop="openModal(AddNodeDialog, {})"
          >
            <v-icon small>mdi-plus</v-icon> {{ $t('nodes.addNode') }}
          </v-btn>
          <v-btn
            v-tooltip="{ text: $t('common.addUsingMouse'), location: 'bottom', openOnClick: !deviceHasHover }"
            size="small"
            variant="flat"
            :color="appStore.mouseMode === MouseMode.ADD_NODE ? 'primary' : 'secondary'"
            style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
            :rounded="0"
            @click.stop="chooseTool('node')"
          >
            <v-icon small>mdi-cursor-default-outline</v-icon> {{ $t('nodes.addNode') }}
          </v-btn>
        </div>
        <v-data-table-virtual
          v-if="appStore.bottomBarTab === 'tab-nodes'"
          :key="settledHeight"
          item-height="36"
          class="fixed-left-col"
          :headers="headers.nodes"
          :items="nodes"
          :row-props="nodeRowProps"
          density="compact"
          :height="props.height - 36 - 30"
          fixed-header
          mobile-breakpoint="0"
          item-key="label"
          sort-asc-icon="mdi-menu-up"
          sort-desc-icon="mdi-menu-down"
        >
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <template v-for="column in columns" :key="column.key">
                <th
                  :class="{ 'v-data-table__th--sorted': isSorted(column) }"
                  class="v-data-table__td v-data-table-column--align-start v-data-table__th v-data-table__th--sortable"
                >
                  <div class="v-data-table-header__content">
                    <div class="mr-0 cursor-pointer" @click="() => toggleSort(column)">
                      {{ capitalize($t(column.title)) }}
                      <span
                        v-if="column.units"
                        class="font-weight-regular"
                        v-html="`[${formatMeasureAsHTML(appStore.units[column.units])}]`"
                      ></span>
                    </div>
                    <HelpTip v-if="column.help" :topic="column.help" location="top" />
                    <v-icon
                      v-if="column.sortable"
                      :icon="getSortIcon(column)"
                      class="v-data-table-header__sort-icon"
                    ></v-icon>
                    <v-icon v-if="column.removable" icon="$close" @click="() => remove(column.key)"></v-icon>
                  </div>
                </th>
              </template>
            </tr>
          </template>
          <template #item.label="{ item }">
            <input
              :value="item.label"
              class="inline-edit"
              @change="changeLabel('nodes', item, $event.target as HTMLInputElement)"
            />
          </template>
          <template #item.coords="{ item }">
            <div class="d-flex">
              <div class="inline-edit-group mr-2">
                <label :for="`coords0-${item.label}`" class="input-before">x</label>
                <input
                  :id="`coords0-${item.label}`"
                  :value="float2String(appStore.convertLength(item.coords[0]))"
                  class="inline-edit"
                  style="width: 60px"
                  @keydown="checkNumber($event)"
                  @change="
                    changeSetArrayItem(
                      item,
                      'coords',
                      0,
                      $event.target as HTMLInputElement,
                      appStore.convertInverseLength
                    )
                  "
                />
              </div>
              <div class="inline-edit-group mr-2">
                <label :for="`coords2-${item.label}`" class="input-before">{{ appStore.axes.v }}</label>
                <input
                  :id="`coords2-${item.label}`"
                  :value="float2String(appStore.vertical(appStore.convertLength(item.coords[2])))"
                  class="inline-edit"
                  style="width: 60px"
                  @keydown="checkNumber($event)"
                  @change="
                    changeSetArrayItem(item, 'coords', 2, $event.target as HTMLInputElement, (v) =>
                      appStore.vertical(appStore.convertInverseLength(v))
                    )
                  "
                />
              </div>
            </div>
          </template>
          <template #item.bcs="{ item }">
            <div class="d-flex align-center">
              <div class="mr-2">
                <SupportPicker compact :bcs="item.bcs" @select="(type) => setSupportType(item, type)" />
              </div>
              <div class="inline-edit-group">
                <label :for="`bcs0-${item.label}`" class="input-before">D<sub>x</sub></label>
                <div class="inline-edit">
                  <v-checkbox-btn
                    :id="`bcs0-${item.label}`"
                    density="compact"
                    inline
                    :model-value="item.bcs.has(0)"
                    @click="toggleSet(item, 'bcs', 0)"
                  />
                </div>
              </div>
              <div class="inline-edit-group mx-2">
                <label :for="`bcs1-${item.label}`" class="input-before"
                  >D<sub>{{ appStore.axes.v }}</sub></label
                >
                <div class="inline-edit">
                  <v-checkbox-btn
                    :id="`bcs1-${item.label}`"
                    density="compact"
                    inline
                    :model-value="item.bcs.has(2)"
                    @click="toggleSet(item, 'bcs', 2)"
                  />
                </div>
              </div>
              <div class="inline-edit-group">
                <label :for="`bcs2-${item.label}`" class="input-before"
                  >R<sub>{{ appStore.axes.r }}</sub></label
                >
                <div class="inline-edit">
                  <v-checkbox-btn
                    :id="`bcs2-${item.label}`"
                    density="compact"
                    inline
                    :model-value="item.bcs.has(4)"
                    @click="toggleSet(item, 'bcs', 4)"
                  />
                </div>
              </div>
              <div class="inline-edit-group ml-2">
                <label :for="`lcs-${item.label}`" class="input-before" :title="$t('nodes.lcsAngle')">&alpha;</label>
                <input
                  :id="`lcs-${item.label}`"
                  :value="float2String(appStore.angle(nodeLcsAngle(item)))"
                  class="inline-edit"
                  style="width: 44px"
                  :title="$t('nodes.lcsAngle')"
                  @keydown="checkNumber($event)"
                  @change="changeNodeLcsAngle(item, $event.target as HTMLInputElement)"
                />
                <div class="input-after">&deg;</div>
              </div>
            </div>
          </template>
          <template #item.loads="{ item }">
            <!-- In the modal analysis a node's loads are its masses -->
            <div v-if="viewerStore.analysis === 'modal'" class="d-flex align-center" style="height: 28px">
              <v-btn
                icon="mdi-plus-circle"
                density="compact"
                variant="text"
                :title="$t('loads.addNodalMass')"
                :aria-label="$t('loads.addNodalMass')"
                @click="openModal(MassDialog, { kind: 'node', target: String(item.label) })"
              />
              <v-chip-group v-if="nodeMassChips(item).length > 0">
                <v-chip
                  v-for="chip in nodeMassChips(item)"
                  :key="chip.index"
                  density="compact"
                  @click="openModal(MassDialog, { kind: 'node', index: chip.index })"
                  >{{ chip.text }}</v-chip
                >
              </v-chip-group>
            </div>
            <div v-else class="d-flex align-center" style="height: 28px">
              <v-btn
                icon="mdi-plus-circle"
                density="compact"
                variant="text"
                :title="$t('loads.addNodalLoad')"
                :aria-label="$t('loads.addNodalLoad')"
                @click="openModal(AddNodalLoad, { label: item.label })"
              >
              </v-btn>
              <div v-if="nodeLoadChips(item).length > 0">
                <v-chip-group>
                  <v-chip
                    v-for="(chip, index) in nodeLoadChips(item)"
                    :key="index"
                    density="compact"
                    @click="
                      openModal(EditNodalLoad, {
                        index: chip.index,
                        type: chip.type,
                      })
                    "
                  >
                    <span v-html="chip.text"></span
                  ></v-chip>
                </v-chip-group>
              </div>
              <div v-else></div>
            </div>
          </template>
          <template #item.actions="{ item }">
            <div class="d-flex">
              <v-btn
                density="compact"
                variant="text"
                icon="mdi-pencil"
                :title="$t('nodes.editNode')"
                :aria-label="$t('nodes.editNode')"
                @click="openModal(EditNode, { label: item.label })"
              ></v-btn>
              <v-btn
                density="compact"
                variant="text"
                icon="mdi-close"
                :title="$t('common.delete')"
                :aria-label="$t('common.delete')"
                @click="deleteNode(item.label)"
              ></v-btn>
            </div>
          </template>
        </v-data-table-virtual>
      </v-window-item>

      <v-window-item
        :value="'tab-elements'"
        :transition="false"
        :reverse-transition="false"
        :style="`height: ${props.height - 36}px`"
      >
        <div class="border-b border-t">
          <v-btn
            v-tooltip="{ text: $t('common.addUsingDialog'), location: 'bottom', openOnClick: !deviceHasHover }"
            size="small"
            variant="flat"
            color="secondary"
            :rounded="0"
            @click.stop="if (useProjectStore().solver.domain.nodes.size >= 2) openModal(AddElementDialog, {});"
          >
            <v-icon small>mdi-plus</v-icon> {{ $t('elements.addElement') }}
          </v-btn>
          <v-btn
            id="addElementUsingMouse"
            v-tooltip="{ text: $t('common.addUsingMouse'), location: 'bottom', openOnClick: !deviceHasHover }"
            size="small"
            variant="flat"
            :color="appStore.mouseMode === MouseMode.ADD_ELEMENT ? 'primary' : 'secondary'"
            style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
            :rounded="0"
            @click.stop="chooseTool('element')"
          >
            <v-icon small>mdi-cursor-default-outline</v-icon> {{ $t('elements.addElement') }}
          </v-btn>
        </div>

        <v-data-table-virtual
          v-if="appStore.bottomBarTab === 'tab-elements'"
          :key="settledHeight"
          item-height="36"
          :headers="headers.elements"
          class="fixed-left-col"
          :items="elements"
          :row-props="elementRowProps"
          density="compact"
          :height="props.height - 36 - 30"
          fixed-header
          mobile-breakpoint="0"
          item-key="label"
          sort-asc-icon="mdi-menu-up"
          sort-desc-icon="mdi-menu-down"
        >
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <template v-for="column in columns" :key="column.key">
                <th
                  :class="{ 'v-data-table__th--sorted': isSorted(column) }"
                  class="v-data-table__td v-data-table-column--align-start v-data-table__th v-data-table__th--sortable"
                >
                  <div class="v-data-table-header__content">
                    <span class="cursor-pointer" @click="() => toggleSort(column)">{{
                      capitalize($t(column.title))
                    }}</span>
                    <HelpTip v-if="column.help" :topic="column.help" location="top" />
                    <v-icon
                      v-if="column.sortable"
                      :icon="getSortIcon(column)"
                      class="v-data-table-header__sort-icon"
                    ></v-icon>
                    <v-icon v-if="column.removable" icon="$close" @click="() => remove(column.key)"></v-icon>
                  </div>
                </th>
              </template>
            </tr>
          </template>
          <template #item.label="{ item }">
            <input
              :value="item.label"
              class="inline-edit"
              @change="changeLabel('elements', item, $event.target as HTMLInputElement)"
            />
          </template>
          <template #item.type> Beam2D </template>
          <template #item.nodes="{ item }">
            <div class="d-flex">
              <EntitySelect
                :model-value="item.nodes[0]"
                :items="nodes"
                :exclude="item.nodes[1]"
                :prefix="$t('common.node')"
                style="width: 100px"
                @update:model-value="changeElementNode(item, 0, $event)"
              />
              <a
                v-tooltip="{ text: $t('elements.swapNodeOrder'), location: 'bottom', openOnClick: !deviceHasHover }"
                href="#"
                class="text-decoration-none text-primary"
                :aria-label="$t('elements.swapNodeOrder')"
                @click.stop="swapNodes(item)"
              >
                <v-icon small>mdi-swap-horizontal</v-icon>
              </a>
              <EntitySelect
                :model-value="item.nodes[1]"
                :items="nodes"
                :exclude="item.nodes[0]"
                :prefix="$t('common.node')"
                style="width: 100px"
                @update:model-value="changeElementNode(item, 1, $event)"
              />
            </div>
          </template>
          <template #item.material="{ item }">
            <!--
              Not `.number`: the domain keys its materials and cross sections by the label as text,
              so a label read back as a number finds nothing and the element is left with neither.
            -->
            <select
              :value="item.mat"
              class="mini-select flex-shrink-0"
              style="width: 100%"
              @change="changeElementProperty(item, 'mat', ($event.target as HTMLSelectElement).value)"
            >
              <option v-for="node in materials" :key="node.label" :value="node.label">
                {{ node.label }}
              </option>
            </select>
          </template>
          <template #item.cs="{ item }">
            <!--
              Not `.number`: the domain keys its materials and cross sections by the label as text,
              so a label read back as a number finds nothing and the element is left with neither.
            -->
            <select
              :value="item.cs"
              class="mini-select flex-shrink-0"
              style="width: 100%"
              @change="changeElementProperty(item, 'cs', ($event.target as HTMLSelectElement).value)"
            >
              <option v-for="node in crossSections" :key="node.label" :value="node.label">
                {{ node.label }}
              </option>
            </select>
          </template>
          <template #item.hinges[0]="{ item }">
            <div class="d-flex hinges">
              <v-checkbox-btn
                :id="`bcs0-${item.label}`"
                density="compact"
                inline
                :model-value="item.hinges[0]"
                @click="toggleArray(item, 'hinges', 0)"
              />
              <v-icon icon="mdi-minus" :size="20" />
              <v-checkbox-btn
                :id="`bcs0-${item.label}`"
                density="compact"
                inline
                :model-value="item.hinges[1]"
                @click="toggleArray(item, 'hinges', 1)"
              />
            </div>
          </template>
          <template #item.loads="{ item }">
            <!-- In the modal analysis an element's loads are its masses -->
            <div v-if="viewerStore.analysis === 'modal'" class="d-flex align-center" style="height: 28px">
              <v-btn
                icon="mdi-plus-circle"
                density="compact"
                variant="text"
                :title="$t('loads.addElementMass')"
                :aria-label="$t('loads.addElementMass')"
                @click="openModal(MassDialog, { kind: 'element', target: String(item.label) })"
              />
              <v-chip-group v-if="elementMassChips(item).length > 0">
                <v-chip
                  v-for="chip in elementMassChips(item)"
                  :key="chip.index"
                  density="compact"
                  @click="openModal(MassDialog, { kind: 'element', index: chip.index })"
                  >{{ chip.text }}</v-chip
                >
              </v-chip-group>
            </div>
            <!-- As tall as the other tables' rows, as the nodes' loads are: a chip group pads itself out -->
            <div v-else class="d-flex align-center" style="height: 28px">
              <v-btn
                icon="mdi-plus-circle"
                density="compact"
                variant="text"
                :title="$t('loads.addElementLoad')"
                :aria-label="$t('loads.addElementLoad')"
                @click="openModal(AddElementLoad, { label: item.label })"
              >
              </v-btn>
              <div
                v-if="useProjectStore().loadCase.elementLoadList.filter((nl) => nl.target === item.label).length > 0"
              >
                <v-chip-group>
                  <v-chip
                    v-for="(el, index) in formatElementLoadsAtElement(item)"
                    :key="index"
                    density="compact"
                    @click="openModal(EditElementLoad, { index: el[0] })"
                  >
                    <span v-html="el[1]"></span
                  ></v-chip>
                </v-chip-group>
              </div>
              <div v-else></div>
            </div>
          </template>
          <template #item.actions="{ item }">
            <div class="text-no-wrap">
              <v-btn
                density="compact"
                variant="text"
                icon="mdi-matrix"
                :title="$t('common.elementMatrices')"
                :aria-label="$t('common.elementMatrices')"
                @click="layoutStore.openWidget($t('common.elementMatrices'), ElementMatrices, { label: item.label })"
              ></v-btn>
              <v-btn
                density="compact"
                variant="text"
                icon="mdi-close"
                :title="$t('common.delete')"
                :aria-label="$t('common.delete')"
                @click="deleteElement(item.label)"
              ></v-btn>
            </div>
          </template>
        </v-data-table-virtual>
      </v-window-item>

      <v-window-item
        :value="'tab-loads'"
        :transition="false"
        :reverse-transition="false"
        :style="`height: ${props.height - 36}px`"
      >
        <template v-if="viewerStore.analysis !== 'modal'">
          <div class="border-b border-t">
            <v-btn
              size="small"
              variant="flat"
              color="secondary"
              :rounded="0"
              @click.stop="if (useProjectStore().solver.domain.nodes.size > 0) openModal(AddNodalLoad);"
            >
              <v-icon small>mdi-plus</v-icon> {{ $t('loads.addNodalLoad') }}
            </v-btn>
            <v-btn
              size="small"
              variant="flat"
              color="secondary"
              style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
              :rounded="0"
              @click.stop="if (useProjectStore().solver.domain.elements.size > 0) openModal(AddElementLoad);"
            >
              <v-icon small>mdi-plus</v-icon>
              {{
                appStore.workspace === 'influence'
                  ? $t('loadType.concentrated_deformation')
                  : $t('loads.addElementLoad')
              }}
            </v-btn>
            <!--
            Said where the loads are, because a switched-off load is easy to forget and the results
            are then read as if the whole model were carrying.
          -->
            <v-chip v-if="switchedOffLoads > 0" size="small" color="warning" variant="tonal" class="ml-2">
              {{ $t('loads.someSwitchedOff', { n: switchedOffLoads }) }}
            </v-chip>
          </div>
          <v-data-table-virtual
            v-if="appStore.bottomBarTab === 'tab-loads'"
            :key="settledHeight"
            item-height="36"
            :headers="headers.loads"
            :items="loads"
            :row-props="loadRowProps"
            density="compact"
            :height="props.height - 36 - 30"
            fixed-header
            mobile-breakpoint="0"
            item-key="label"
            sort-asc-icon="mdi-menu-up"
            sort-desc-icon="mdi-menu-down"
          >
            <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
              <tr>
                <template v-for="column in columns" :key="column.key">
                  <th
                    :class="{ 'v-data-table__th--sorted': isSorted(column) }"
                    class="v-data-table__td v-data-table-column--align-start v-data-table__th v-data-table__th--sortable"
                  >
                    <div class="v-data-table-header__content">
                      <div class="cursor-pointer" @click="() => toggleSort(column)">
                        {{ capitalize($t(column.title)) }}
                        <span
                          v-if="column.units"
                          class="font-weight-regular"
                          v-html="`[${formatMeasureAsHTML(appStore.units[column.units])}]`"
                        ></span>
                      </div>
                      <HelpTip v-if="column.help" :topic="column.help" location="top" />
                      <v-icon
                        v-if="column.sortable"
                        :icon="getSortIcon(column)"
                        class="v-data-table-header__sort-icon"
                      ></v-icon>
                      <v-icon v-if="column.removable" icon="$close" @click="() => remove(column.key)"></v-icon>
                    </div>
                  </th>
                </template>
              </tr>
            </template>

            <!--
            Switched off, a load stays in the model with its numbers and simply does not reach the
            solve; the row and the symbol on the drawing go grey so it is plain that it is there
            and not counted. The name beside it is for telling several of them apart.
          -->
            <template #item.active="{ item }">
              <v-checkbox-btn
                :model-value="item.ref.active"
                density="compact"
                hide-details
                :title="item.ref.active ? $t('loads.switchOff') : $t('loads.switchOn')"
                @update:model-value="setLoadActive(item.ref, $event as boolean)"
              />
            </template>

            <template #item.label="{ item }">
              <div class="inline-edit-group load">
                <input
                  :value="item.ref.label"
                  class="inline-edit"
                  style="width: 110px"
                  :placeholder="$t('common.name')"
                  @change="setLoadLabel(item.ref, $event.target as HTMLInputElement)"
                />
              </div>
            </template>

            <!--
            A word for the type takes a column of its own width in every language; a mark that
            reads the same as the symbol on the drawing takes a corner of one. The name is spelled
            out in the title and for anyone not reading the shape - never the icon alone.
          -->
            <template #item.type="{ item }">
              <span class="load-type-icon" :title="loadTypeLabel(item)">
                <svg v-if="loadTypeKey(item) === 'node'" viewBox="0 0 20 16" width="20" height="16" aria-hidden="true">
                  <line x1="10" y1="1" x2="10" y2="9" stroke="currentColor" stroke-width="1.5" />
                  <polygon points="10,12 7,6 13,6" fill="currentColor" />
                  <circle cx="10" cy="13" r="1.6" fill="currentColor" />
                </svg>
                <svg
                  v-else-if="loadTypeKey(item) === 'prescribed'"
                  viewBox="0 0 20 16"
                  width="20"
                  height="16"
                  aria-hidden="true"
                >
                  <!-- a pin moved: where it was, dashed, where it went, and the move between them; a pin as
                     the support picker draws one, a bare triangle, since a line under it is a roller -->
                  <polygon
                    points="5,1.5 1.2,8 8.8,8"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1"
                    stroke-linejoin="round"
                    stroke-dasharray="1.6 1.2"
                  />
                  <polygon
                    points="14.5,7.5 10.2,14.5 18.8,14.5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linejoin="round"
                  />
                  <line x1="7.4" y1="5.2" x2="10.6" y2="7.7" stroke="currentColor" stroke-width="1.2" />
                  <polygon points="12.5,9.2 9.3,8.9 10.9,6.5" fill="currentColor" />
                </svg>
                <svg
                  v-else-if="loadTypeKey(item) === 'udl'"
                  viewBox="0 0 20 16"
                  width="20"
                  height="16"
                  aria-hidden="true"
                >
                  <line x1="2" y1="11" x2="18" y2="11" stroke="currentColor" stroke-width="1.2" />
                  <g v-for="x in [5, 10, 15]" :key="x">
                    <line :x1="x" y1="3" :x2="x" y2="11" stroke="currentColor" stroke-width="1.2" />
                    <polygon :points="`${x},11 ${x - 1.6},7.5 ${x + 1.6},7.5`" fill="currentColor" />
                  </g>
                </svg>
                <svg
                  v-else-if="loadTypeKey(item) === 'trapezoidal'"
                  viewBox="0 0 20 16"
                  width="20"
                  height="16"
                  aria-hidden="true"
                >
                  <line x1="2" y1="11" x2="18" y2="11" stroke="currentColor" stroke-width="1.2" />
                  <path d="M 5 8 L 10 5 L 15 2" fill="none" stroke="currentColor" stroke-width="1.2" />
                  <g v-for="(y0, x) in { 5: 8, 10: 5, 15: 2 }" :key="x">
                    <line :x1="x" :y1="y0" :x2="x" y2="11" stroke="currentColor" stroke-width="1.2" />
                    <polygon :points="`${x},11 ${Number(x) - 1.5},8 ${Number(x) + 1.5},8`" fill="currentColor" />
                  </g>
                </svg>
                <svg
                  v-else-if="loadTypeKey(item) === 'concentrated'"
                  viewBox="0 0 20 16"
                  width="20"
                  height="16"
                  aria-hidden="true"
                >
                  <line x1="2" y1="11" x2="18" y2="11" stroke="currentColor" stroke-width="1.2" />
                  <line x1="10" y1="1" x2="10" y2="11" stroke="currentColor" stroke-width="1.8" />
                  <polygon points="10,11 6.5,4.5 13.5,4.5" fill="currentColor" />
                </svg>
                <!-- a letter rather than a pictogram: a thermometer at this size read as the nodal
                   force's dot and shaft, and ΔT is already how the components beside it are named -->
                <span v-else-if="loadTypeKey(item) === 'temperature'" class="load-type-glyph">ΔT</span>
                <svg
                  v-else-if="loadTypeKey(item) === 'concentrated_deformation'"
                  viewBox="0 0 20 16"
                  width="20"
                  height="16"
                  aria-hidden="true"
                >
                  <!-- the element opened at a hinge, its two sides turned against each other -->
                  <line x1="1" y1="11" x2="7.4" y2="11" stroke="currentColor" stroke-width="1.5" />
                  <line x1="12.6" y1="11" x2="19" y2="11" stroke="currentColor" stroke-width="1.5" />
                  <circle cx="10" cy="11" r="2.6" fill="none" stroke="currentColor" stroke-width="1.3" />
                  <path d="M 2.5 7.5 A 6 6 0 0 1 6.6 3.4" fill="none" stroke="currentColor" stroke-width="1.1" />
                  <polygon points="8.4,2.6 5.6,1.9 6.4,4.9" fill="currentColor" />
                  <path d="M 17.5 7.5 A 6 6 0 0 0 13.4 3.4" fill="none" stroke="currentColor" stroke-width="1.1" />
                  <polygon points="11.6,2.6 14.4,1.9 13.6,4.9" fill="currentColor" />
                </svg>
                <span class="sr-only">{{ loadTypeLabel(item) }}</span>
              </span>
            </template>

            <template #item.load.values="{ item }">
              <div v-if="item.type === 'node'" class="d-flex">
                <div class="inline-edit-group load mr-2">
                  <label class="input-before">F<sub>x</sub></label>
                  <input
                    :value="appStore.convertForce(inPlaneValues(item.ref.values)[0])"
                    class="inline-edit"
                    @keydown="checkNumber($event)"
                    @change="
                      changeSetArrayItem(
                        item.ref,
                        'values',
                        0,
                        $event.target as HTMLInputElement,
                        appStore.convertInverseForce
                      )
                    "
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Force)"></div>
                </div>
                <div class="inline-edit-group load mr-2">
                  <span class="input-before"
                    >F<sub>{{ appStore.axes.v }}</sub></span
                  >
                  <input
                    :value="appStore.vertical(appStore.convertForce(inPlaneValues(item.ref.values)[2]))"
                    class="inline-edit"
                    @keydown="checkNumber($event)"
                    @change="
                      changeSetArrayItem(item.ref, 'values', 2, $event.target as HTMLInputElement, (v) =>
                        appStore.vertical(appStore.convertInverseForce(v))
                      )
                    "
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Force)"></div>
                </div>
                <div class="inline-edit-group load">
                  <span class="input-before"
                    >M<sub>{{ appStore.axes.r }}</sub></span
                  >
                  <input
                    :value="appStore.convertMoment(inPlaneValues(item.ref.values)[4])"
                    class="inline-edit"
                    @keydown="checkNumber($event)"
                    @change="
                      changeSetArrayItem(
                        item.ref,
                        'values',
                        4,
                        $event.target as HTMLInputElement,
                        appStore.convertInverseMoment
                      )
                    "
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Moment)"></div>
                </div>
              </div>

              <div v-if="item.type === 'prescribed'" class="d-flex">
                <div
                  class="inline-edit-group load mr-2"
                  :class="{ disabled: !isDofSupported(item.ref.target, DofID.Dx) }"
                  style="width: 128px"
                >
                  <label class="input-before">D<sub>x</sub></label>
                  <input
                    :value="appStore.convertDisplacement(inPlaneValues(item.ref.prescribedValues)[0])"
                    class="inline-edit"
                    :disabled="!isDofSupported(item.ref.target, DofID.Dx)"
                    @keydown="checkNumber($event)"
                    @change="
                      changeSetArrayItem(
                        item.ref,
                        'prescribedValues',
                        0,
                        $event.target as HTMLInputElement,
                        appStore.convertInverseDisplacement
                      )
                    "
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Displacement)"></div>
                </div>
                <div
                  class="inline-edit-group load mr-2"
                  :class="{ disabled: !isDofSupported(item.ref.target, DofID.Dz) }"
                  style="width: 128px"
                >
                  <span class="input-before"
                    >D<sub>{{ appStore.axes.v }}</sub></span
                  >
                  <input
                    :value="
                      appStore.vertical(appStore.convertDisplacement(inPlaneValues(item.ref.prescribedValues)[2]))
                    "
                    class="inline-edit"
                    :disabled="!isDofSupported(item.ref.target, DofID.Dz)"
                    @keydown="checkNumber($event)"
                    @change="
                      changeSetArrayItem(item.ref, 'prescribedValues', 2, $event.target as HTMLInputElement, (v) =>
                        appStore.vertical(appStore.convertInverseDisplacement(v))
                      )
                    "
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Displacement)"></div>
                </div>
                <div
                  class="inline-edit-group load"
                  :class="{ disabled: !isDofSupported(item.ref.target, DofID.Ry) }"
                  style="width: 128px"
                >
                  <span class="input-before"
                    >R<sub>{{ appStore.axes.r }}</sub></span
                  >
                  <input
                    :value="inPlaneValues(item.ref.prescribedValues)[4]"
                    class="inline-edit"
                    :disabled="!isDofSupported(item.ref.target, DofID.Ry)"
                    @keydown="checkNumber($event)"
                    @change="
                      changeSetArrayItem(item.ref, 'prescribedValues', 4, $event.target as HTMLInputElement, (v) => v)
                    "
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Angle)"></div>
                </div>
              </div>

              <div v-if="item.type === 'element' && loadType(item.ref) === 'concentrated_deformation'" class="d-flex">
                <div class="inline-edit-group load mr-2">
                  <span class="input-before" v-html="'&Delta;u'"></span>
                  <input
                    :value="appStore.convertLength(item.ref.values[0])"
                    class="inline-edit"
                    style="width: 60px"
                    @keydown="checkNumber($event)"
                    @change="
                      changeSetArrayItem(
                        item.ref,
                        'values',
                        0,
                        $event.target as HTMLInputElement,
                        appStore.convertInverseLength
                      )
                    "
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Length)"></div>
                </div>
                <div class="inline-edit-group load mr-2">
                  <span class="input-before" v-html="'&Delta;w'"></span>
                  <input
                    :value="appStore.convertLength(item.ref.values[1])"
                    class="inline-edit"
                    style="width: 60px"
                    @keydown="checkNumber($event)"
                    @change="
                      changeSetArrayItem(
                        item.ref,
                        'values',
                        1,
                        $event.target as HTMLInputElement,
                        appStore.convertInverseLength
                      )
                    "
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Length)"></div>
                </div>
                <div class="inline-edit-group load mr-2">
                  <span class="input-before" v-html="'&Delta;&phi;'"></span>
                  <input
                    :value="item.ref.values[2]"
                    class="inline-edit"
                    style="width: 60px"
                    @keydown="checkNumber($event)"
                    @change="changeSetArrayItem(item.ref, 'values', 2, $event.target as HTMLInputElement, (v) => v)"
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Angle)"></div>
                </div>
                <div class="inline-edit-group load">
                  <span class="input-before">x</span>
                  <input
                    :value="appStore.convertLength(item.ref.values[3])"
                    :title="loadPositionRange(item.ref)"
                    class="inline-edit"
                    style="width: 60px"
                    @keydown="checkNumber($event)"
                    @change="setLoadPosition(item.ref, $event.target as HTMLInputElement)"
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Length)"></div>
                </div>
              </div>

              <div
                v-if="item.type === 'element' && loadType(item.ref) !== 'concentrated_deformation'"
                class="d-flex flex-grow-0 align-content-center"
              >
                <template
                  v-if="loadType(item.ref) === 'trapezoidal' && item.ref instanceof BeamElementTrapezoidalEdgeLoad"
                >
                  <div class="inline-edit-group load mr-2">
                    <span class="input-before" v-html="'f<sub>x1</sub>'"></span>
                    <input
                      :value="appStore.convertForceDistance(item.ref.startValues[0])"
                      class="inline-edit"
                      style="width: 60px"
                      @keydown="checkNumber($event)"
                      @change="
                        changeSetArrayItem(
                          item.ref,
                          'startValues',
                          0,
                          $event.target as HTMLInputElement,
                          appStore.convertInverseForceDistance
                        )
                      "
                    />
                    <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.ForceDistance)"></div>
                  </div>
                  <div class="inline-edit-group load mr-2">
                    <span class="input-before" v-html="'f<sub>x2</sub>'"></span>
                    <input
                      :value="appStore.convertForceDistance(item.ref.endValues[0])"
                      class="inline-edit"
                      style="width: 60px"
                      @keydown="checkNumber($event)"
                      @change="
                        changeSetArrayItem(
                          item.ref,
                          'endValues',
                          0,
                          $event.target as HTMLInputElement,
                          appStore.convertInverseForceDistance
                        )
                      "
                    />
                    <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.ForceDistance)"></div>
                  </div>
                  <div class="inline-edit-group load mr-2">
                    <span class="input-before" v-html="`f<sub>${appStore.axes.v}1</sub>`"></span>
                    <input
                      :value="appStore.vertical(appStore.convertForceDistance(item.ref.startValues[1]))"
                      class="inline-edit"
                      style="width: 60px"
                      @keydown="checkNumber($event)"
                      @change="
                        changeSetArrayItem(item.ref, 'startValues', 1, $event.target as HTMLInputElement, (v) =>
                          appStore.vertical(appStore.convertInverseForceDistance(v))
                        )
                      "
                    />
                    <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.ForceDistance)"></div>
                  </div>
                  <div class="inline-edit-group load mr-2">
                    <span class="input-before" v-html="`f<sub>${appStore.axes.v}2</sub>`"></span>
                    <input
                      :value="appStore.vertical(appStore.convertForceDistance(item.ref.endValues[1]))"
                      class="inline-edit"
                      style="width: 60px"
                      @keydown="checkNumber($event)"
                      @change="
                        changeSetArrayItem(item.ref, 'endValues', 1, $event.target as HTMLInputElement, (v) =>
                          appStore.vertical(appStore.convertInverseForceDistance(v))
                        )
                      "
                    />
                    <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.ForceDistance)"></div>
                  </div>
                  <!--
                  Where the load sits on the element. Left empty it covers the whole of it, which
                  is what a trapezoidal load has always been.
                -->
                  <div class="inline-edit-group load mr-2">
                    <span class="input-before" v-html="'x<sub>1</sub>'"></span>
                    <input
                      :value="loadSpanDisplay(item.ref, 'from')"
                      class="inline-edit"
                      style="width: 60px"
                      :placeholder="$t('loads.wholeElement')"
                      :title="loadSpanRange(item.ref)"
                      @keydown="checkNumber($event)"
                      @change="setLoadSpan(item.ref, 'from', $event.target as HTMLInputElement)"
                    />
                    <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Length)"></div>
                  </div>
                  <div class="inline-edit-group load mr-2">
                    <span class="input-before" v-html="'x<sub>2</sub>'"></span>
                    <input
                      :value="loadSpanDisplay(item.ref, 'to')"
                      class="inline-edit"
                      style="width: 60px"
                      :placeholder="$t('loads.wholeElement')"
                      :title="loadSpanRange(item.ref)"
                      @keydown="checkNumber($event)"
                      @change="setLoadSpan(item.ref, 'to', $event.target as HTMLInputElement)"
                    />
                    <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Length)"></div>
                  </div>
                </template>
                <template v-else>
                  <div class="inline-edit-group load mr-2">
                    <span v-if="loadType(item.ref) === 'udl'" class="input-before">f<sub>x</sub></span>
                    <span v-else-if="loadType(item.ref) === 'concentrated'" class="input-before">F<sub>x</sub></span>
                    <span v-else-if="loadType(item.ref) === 'concentrated_deformation'" class="input-before"
                      >D<sub>x</sub></span
                    >
                    <span
                      v-else-if="loadType(item.ref) === 'temperature'"
                      class="input-before"
                      v-html="$t('loads.temperatureDeltaTs')"
                    ></span>
                    <input
                      :value="elementLoadToMain(item.ref, item.ref.values[0])"
                      class="inline-edit"
                      style="width: 60px"
                      @keydown="checkNumber($event)"
                      @change="
                        changeSetArrayItem(
                          item.ref,
                          'values',
                          0,
                          $event.target as HTMLInputElement,
                          elementLoadInverseConverter(item.ref, 0)
                        )
                      "
                    />
                    <div class="input-after" v-html="formatMeasureAsHTML(elementLoadMainUnits(item.ref))"></div>
                  </div>
                  <div class="inline-edit-group load mr-2">
                    <span v-if="loadType(item.ref) === 'udl'" class="input-before"
                      >f<sub>{{ appStore.axes.v }}</sub></span
                    >
                    <span v-else-if="loadType(item.ref) === 'concentrated'" class="input-before"
                      >F<sub>{{ appStore.axes.v }}</sub></span
                    >
                    <span v-else-if="loadType(item.ref) === 'concentrated_deformation'" class="input-before"
                      >D<sub>{{ appStore.axes.v }}</sub></span
                    >
                    <span
                      v-else-if="loadType(item.ref) === 'temperature'"
                      class="input-before"
                      v-html="$t('loads.temperatureDeltaTbt')"
                    ></span>
                    <input
                      :value="
                        loadType(item.ref) === 'temperature'
                          ? elementLoadToMoment(item.ref, item.ref.values[1])
                          : elementLoadToMain(item.ref, item.ref.values[1])
                      "
                      class="inline-edit"
                      style="width: 60px"
                      @keydown="checkNumber($event)"
                      @change="
                        changeSetArrayItem(
                          item.ref,
                          'values',
                          1,
                          $event.target as HTMLInputElement,
                          elementLoadInverseConverter(item.ref, 1)
                        )
                      "
                    />
                    <div
                      class="input-after"
                      v-html="
                        formatMeasureAsHTML(
                          loadType(item.ref) === 'temperature'
                            ? elementLoadMomentUnits(item.ref)
                            : elementLoadMainUnits(item.ref)
                        )
                      "
                    ></div>
                  </div>
                </template>

                <div
                  v-if="item.ref instanceof BeamConcentratedLoad || item.ref instanceof BeamConcentratedDeformation"
                  class="inline-edit-group load mr-2"
                >
                  <span v-if="item.ref instanceof BeamConcentratedLoad" class="input-before"
                    >M<sub>{{ appStore.axes.r }}</sub></span
                  >
                  <span v-else class="input-before"
                    >R<sub>{{ appStore.axes.r }}</sub></span
                  >
                  <input
                    :value="elementLoadToMoment(item.ref, item.ref.values[2])"
                    class="inline-edit"
                    style="width: 60px"
                    @keydown="checkNumber($event)"
                    @change="
                      changeSetArrayItem(
                        item.ref,
                        'values',
                        2,
                        $event.target as HTMLInputElement,
                        elementLoadFromMoment(item.ref)
                      )
                    "
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(elementLoadMomentUnits(item.ref))"></div>
                </div>

                <div
                  v-if="item.ref instanceof BeamConcentratedLoad || item.ref instanceof BeamConcentratedDeformation"
                  class="inline-edit-group load mr-2"
                >
                  <span class="input-before">d</span>
                  <input
                    :value="appStore.convertLength(item.ref.values[3])"
                    :title="loadPositionRange(item.ref)"
                    class="inline-edit"
                    style="width: 60px"
                    @keydown="checkNumber($event)"
                    @change="setLoadPosition(item.ref, $event.target as HTMLInputElement)"
                  />
                  <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Length)"></div>
                </div>
                <!-- TODO: Trapezoidal load cant render non LCS -->
                <div
                  v-if="
                    item.ref instanceof BeamElementUniformEdgeLoad ||
                    item.ref instanceof BeamConcentratedLoad ||
                    item.ref instanceof BeamConcentratedDeformation
                  "
                  v-tooltip="{ text: $t('common.lcs'), location: 'bottom', openOnClick: !deviceHasHover }"
                  class="inline-edit-group"
                >
                  <span class="input-before">LCS</span>
                  <div class="inline-edit">
                    <v-checkbox-btn
                      :id="`bcs0-${item.label}`"
                      density="compact"
                      inline
                      :model-value="item.ref.lcs"
                      @click="toggleBoolean(item.ref, 'lcs')"
                    />
                  </div>
                </div>
              </div>
            </template>

            <template #item.target="{ item }">
              <EntitySelect
                v-if="item.type === 'node'"
                :model-value="item.ref.target"
                :items="nodes"
                :prefix="$t('common.node')"
                style="width: 100%"
                @update:model-value="changeLoadTarget(item.ref, $event)"
              />

              <EntitySelect
                v-else-if="item.type === 'prescribed'"
                :model-value="item.ref.target"
                :items="nodes.filter((n) => n.bcs.size > 0)"
                :prefix="$t('common.node')"
                style="width: 100%"
                @update:model-value="changeLoadTarget(item.ref, $event)"
              />

              <EntitySelect
                v-else-if="item.type === 'element'"
                :model-value="item.ref.target"
                :items="elements"
                :prefix="$t('common.element')"
                style="width: 100%"
                @update:model-value="changeLoadTarget(item.ref, $event)"
              />
            </template>

            <template #item.actions="{ item }">
              <div class="d-flex">
                <v-btn
                  density="compact"
                  variant="text"
                  icon="mdi-pencil"
                  :title="$t('loads.editLoad')"
                  :aria-label="$t('loads.editLoad')"
                  @click="openLoadEditor(item.type, item.index)"
                ></v-btn>
                <v-btn
                  v-if="item.type === 'element'"
                  density="compact"
                  variant="text"
                  icon="mdi-close"
                  :title="$t('common.delete')"
                  :aria-label="$t('common.delete')"
                  @click="deleteElementLoad(item.ref)"
                ></v-btn>
                <v-btn
                  v-if="item.type === 'node'"
                  density="compact"
                  variant="text"
                  icon="mdi-close"
                  :title="$t('common.delete')"
                  :aria-label="$t('common.delete')"
                  @click="deleteNodalLoad(item.ref)"
                ></v-btn>
                <v-btn
                  v-if="item.type === 'prescribed'"
                  density="compact"
                  variant="text"
                  icon="mdi-close"
                  :title="$t('common.delete')"
                  :aria-label="$t('common.delete')"
                  @click="deletePrescribedDisplacement(item.ref)"
                ></v-btn>
              </div>
            </template>
          </v-data-table-virtual>
        </template>
        <MassesTable v-else :height="props.height - 36" />
      </v-window-item>

      <v-window-item
        :value="'tab-mats'"
        :style="`height: ${props.height - 36}px`"
        :transition="false"
        :reverse-transition="false"
      >
        <div class="border-b border-t">
          <v-btn size="small" variant="flat" color="secondary" :rounded="0" @click.stop="openModal(AddMaterialDialog)">
            <v-icon small>mdi-plus</v-icon> {{ $t('materials.addMaterial') }}
          </v-btn>
          <v-btn
            size="small"
            variant="flat"
            color="secondary"
            :rounded="0"
            style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
            @click.stop="openModal(MaterialLibraryDialog)"
          >
            <v-icon small>mdi-database-search-outline</v-icon> {{ $t('materials.material_library') }}
          </v-btn>
        </div>

        <v-data-table-virtual
          v-if="appStore.bottomBarTab === 'tab-mats'"
          :key="settledHeight"
          item-height="36"
          :headers="headers.materials"
          class="fixed-left-col"
          :items="materials"
          density="compact"
          :height="props.height - 36 - 30"
          fixed-header
          mobile-breakpoint="0"
          item-key="label"
          sort-asc-icon="mdi-menu-up"
          sort-desc-icon="mdi-menu-down"
        >
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <template v-for="column in columns" :key="column.key">
                <th
                  :class="{ 'v-data-table__th--sorted': isSorted(column) }"
                  class="v-data-table__td v-data-table-column--align-start v-data-table__th v-data-table__th--sortable"
                >
                  <div class="v-data-table-header__content">
                    <div class="cursor-pointer" @click="() => toggleSort(column)">
                      <span v-html="column.key !== 'alpha' ? capitalize($t(column.title)) : 'α<sub>T</sub>'"></span
                      >&nbsp;
                      <span
                        v-if="column.units"
                        class="font-weight-regular"
                        v-html="`[${formatMeasureAsHTML(appStore.units[column.units])}]`"
                      ></span>
                      <v-tooltip
                        v-if="column.tooltip"
                        activator="parent"
                        location="top"
                        :max-width="320"
                        :open-on-click="!deviceHasHover"
                        >{{ $t(column.tooltip) }}</v-tooltip
                      >
                    </div>
                    <HelpTip v-if="column.help" :topic="column.help" location="top" />
                    <v-icon
                      v-if="column.sortable"
                      :icon="getSortIcon(column)"
                      class="v-data-table-header__sort-icon"
                    ></v-icon>
                    <v-icon v-if="column.removable" icon="$close" @click="() => remove(column.key)"></v-icon>
                  </div>
                </th>
              </template>
            </tr>
          </template>

          <template #item.label="{ item }">
            <input
              :value="item.label"
              class="inline-edit"
              @change="changeLabel('materials', item, $event.target as HTMLInputElement)"
            />
          </template>
          <template #item.e="{ item }">
            <input
              :value="formatScientificNumber(appStore.convertPressure(item.e))"
              class="inline-edit"
              @keydown="checkNumber($event)"
              @change="
                changeItem(item, 'e', $event.target as HTMLInputElement, appStore.convertInversePressure, {
                  positive: true,
                })
              "
            />
          </template>
          <template #item.g="{ item }">
            <input
              :value="formatScientificNumber(appStore.convertPressure(item.g))"
              class="inline-edit"
              @keydown="checkNumber($event)"
              @change="
                changeItem(item, 'g', $event.target as HTMLInputElement, appStore.convertInversePressure, {
                  positive: true,
                })
              "
            />
          </template>
          <template #item.alpha="{ item }">
            <input
              :value="formatScientificNumber(appStore.convertThermalExpansion(item.alpha))"
              class="inline-edit"
              @keydown="checkNumber($event)"
              @change="
                changeItem(item, 'alpha', $event.target as HTMLInputElement, appStore.convertInverseThermalExpansion)
              "
            />
          </template>
          <template #item.d="{ item }">
            <input
              :value="formatScientificNumber(appStore.convertDensity(item.d))"
              class="inline-edit"
              @keydown="checkNumber($event)"
              @change="changeItem(item, 'd', $event.target as HTMLInputElement, appStore.convertInverseDensity)"
            />
          </template>
          <template #item.actions="{ item }">
            <v-btn
              density="compact"
              variant="text"
              icon="mdi-close"
              :title="$t('common.delete')"
              :aria-label="$t('common.delete')"
              @click="deleteMaterial(item.label)"
            ></v-btn>
          </template>
        </v-data-table-virtual>
      </v-window-item>

      <v-window-item
        :value="'tab-cs'"
        :style="`height: ${props.height - 36}px`"
        :transition="false"
        :reverse-transition="false"
      >
        <div class="border-b border-t">
          <v-btn
            size="small"
            variant="flat"
            color="secondary"
            :rounded="0"
            @click.stop="openModal(AddCrossSectionDialog)"
          >
            <v-icon small>mdi-plus</v-icon> {{ $t('crossSections.addCrossSection') }}
          </v-btn>
          <v-btn
            size="small"
            variant="flat"
            color="secondary"
            :rounded="0"
            style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
            @click.stop="openModal(CrossSectionLibraryDialog)"
          >
            <v-icon small>mdi-database-search-outline</v-icon> {{ $t('materials.section_library') }}
          </v-btn>
          <v-btn
            size="small"
            variant="flat"
            color="secondary"
            :rounded="0"
            style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
            @click.stop="openModal(PolygonSectionEditor)"
          >
            <v-icon small>mdi-vector-polygon</v-icon> {{ $t('crossSections.addPolygonal') }}
          </v-btn>
        </div>

        <v-data-table-virtual
          v-if="appStore.bottomBarTab === 'tab-cs'"
          :key="settledHeight"
          item-height="36"
          :headers="headers.crossSections"
          class="fixed-left-col"
          :items="crossSections"
          density="compact"
          :height="props.height - 36 - 30"
          fixed-header
          mobile-breakpoint="0"
          item-key="label"
          sort-asc-icon="mdi-menu-up"
          sort-desc-icon="mdi-menu-down"
        >
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <template v-for="column in columns" :key="column.key">
                <th
                  :class="{ 'v-data-table__th--sorted': isSorted(column) }"
                  class="v-data-table__td v-data-table-column--align-start v-data-table__th v-data-table__th--sortable"
                >
                  <div class="v-data-table-header__content">
                    <div class="cursor-pointer" @click="() => toggleSort(column)">
                      {{ capitalize($t(column.title)) }}
                      <span
                        v-if="column.units"
                        class="font-weight-regular"
                        v-html="`[${formatMeasureAsHTML(appStore.units[column.units])}]`"
                      ></span>
                    </div>
                    <HelpTip v-if="column.help" :topic="column.help" location="top" />
                    <v-icon
                      v-if="column.sortable"
                      :icon="getSortIcon(column)"
                      class="v-data-table-header__sort-icon"
                    ></v-icon>
                    <v-icon v-if="column.removable" icon="$close" @click="() => remove(column.key)"></v-icon>
                  </div>
                </th>
              </template>
            </tr>
          </template>

          <template #item.shape="{ item }">
            <button
              class="shape-cell"
              :title="item.shape ? $t('dialogs.polygonSection.editShape') : $t('dialogs.polygonSection.noShape')"
              @click="openModal(PolygonSectionEditor, { label: item.label })"
            >
              <SectionThumbnail v-if="item.shape" :shape="item.shape" :size="26" />
              <v-icon v-else size="18" class="text-disabled">mdi-vector-polygon-variant</v-icon>
            </button>
          </template>
          <template #item.label="{ item }">
            <input
              :value="item.label"
              class="inline-edit"
              @change="changeLabel('crossSections', item, $event.target as HTMLInputElement)"
            />
          </template>
          <template #item.a="{ item }">
            <span v-if="item.shape" class="derived-value" :title="$t('crossSection.derivedFromShape')">
              {{ formatScientificNumber(appStore.convertArea(item.a)) }}
            </span>
            <input
              v-else
              :value="formatScientificNumber(appStore.convertArea(item.a))"
              class="inline-edit"
              @keydown="checkNumber($event)"
              @change="
                changeItem(item, 'a', $event.target as HTMLInputElement, appStore.convertInverseArea, {
                  positive: true,
                })
              "
            />
          </template>
          <template #item.iy="{ item }">
            <span v-if="item.shape" class="derived-value" :title="$t('crossSection.derivedFromShape')">
              {{ formatScientificNumber(appStore.convertAreaM2(item.iy)) }}
            </span>
            <input
              v-else
              :value="formatScientificNumber(appStore.convertAreaM2(item.iy))"
              class="inline-edit"
              @keydown="checkNumber($event)"
              @change="
                changeItem(item, 'iy', $event.target as HTMLInputElement, appStore.convertInverseAreaM2, {
                  positive: true,
                })
              "
            />
          </template>
          <template #item.h="{ item }">
            <span v-if="item.shape" class="derived-value" :title="$t('crossSection.derivedFromShape')">
              {{ formatScientificNumber(appStore.convertSectionLength(item.h)) }}
            </span>
            <input
              v-else
              :value="formatScientificNumber(appStore.convertSectionLength(item.h))"
              class="inline-edit"
              @keydown="checkNumber($event)"
              @change="
                changeItem(item, 'h', $event.target as HTMLInputElement, appStore.convertInverseSectionLength, {
                  positive: true,
                })
              "
            />
          </template>
          <template #item.k="{ item }">
            <input
              :value="formatScientificNumber(item.k)"
              class="inline-edit"
              @keydown="checkNumber($event)"
              @change="changeItem(item, 'k', $event.target as HTMLInputElement, undefined, { positive: true })"
            />
          </template>
          <template #item.actions="{ item }">
            <v-btn
              density="compact"
              variant="text"
              :icon="item.shape ? 'mdi-vector-polygon' : 'mdi-vector-polygon-variant'"
              :color="item.shape ? 'primary' : undefined"
              :title="$t('dialogs.polygonSection.editShape')"
              @click="openModal(PolygonSectionEditor, { label: item.label })"
            ></v-btn>
            <v-btn
              density="compact"
              variant="text"
              icon="mdi-close"
              :title="$t('common.delete')"
              :aria-label="$t('common.delete')"
              @click="deleteCrossSection(item.label)"
            ></v-btn>
          </template>
        </v-data-table-virtual>
      </v-window-item>
      <v-window-item
        :value="'tab-results'"
        :style="`height: ${props.height - 36}px`"
        :transition="false"
        :reverse-transition="false"
      >
        <template v-if="viewerStore.analysis !== 'modal'">
          <div class="border-b border-t">
            <v-btn
              size="small"
              variant="flat"
              color="secondary"
              :rounded="0"
              @click="layoutStore.bottomBarResultsTab = 'nodes'"
            >
              <v-icon small>mdi-square-medium-outline</v-icon> {{ $t('results.nodal_results') }}
            </v-btn>
            <v-btn
              size="small"
              variant="flat"
              color="secondary"
              style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
              :rounded="0"
              @click="layoutStore.bottomBarResultsTab = 'elements'"
            >
              <v-icon small>mdi-vector-line</v-icon> {{ $t('results.element_results') }}
            </v-btn>
            <v-btn
              v-tooltip="{ text: $t('results.exportHint'), location: 'bottom', openOnClick: !deviceHasHover }"
              size="small"
              variant="flat"
              color="secondary"
              style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
              :rounded="0"
              :disabled="!projStore.loadCase.solved"
              @click="exportResults"
            >
              <v-icon small>mdi-file-delimited-outline</v-icon> {{ $t('results.exportCsv') }}
            </v-btn>
            <v-btn
              size="small"
              variant="flat"
              color="secondary"
              style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
              :rounded="0"
              :disabled="!projStore.loadCase.solved"
              @click="copyResults"
            >
              <v-icon small>mdi-content-copy</v-icon> {{ $t('common.copy') }}
            </v-btn>
          </div>
          <v-window v-model="layoutStore.bottomBarResultsTab" disabled>
            <v-window-item value="nodes" :transition="false" :reverse-transition="false">
              <v-data-table-virtual
                v-if="appStore.bottomBarTab === 'tab-results'"
                :key="settledHeight"
                item-height="36"
                :headers="headers.results"
                :items="nodes"
                density="compact"
                :height="props.height - 36 - 30"
                fixed-header
                mobile-breakpoint="0"
                item-key="label"
                sort-asc-icon="mdi-menu-up"
                sort-desc-icon="mdi-menu-down"
              >
                <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
                  <tr>
                    <template v-for="column in columns" :key="column.key">
                      <th
                        :class="{ 'v-data-table__th--sorted': isSorted(column) }"
                        class="v-data-table__td v-data-table-column--align-start v-data-table__th v-data-table__th--sortable"
                      >
                        <div class="v-data-table-header__content">
                          <span class="cursor-pointer" @click="() => toggleSort(column)">{{
                            capitalize($t(column.title))
                          }}</span>
                          <HelpTip v-if="column.help" :topic="column.help" location="top" />
                          <v-icon
                            v-if="column.sortable"
                            :icon="getSortIcon(column)"
                            class="v-data-table-header__sort-icon"
                          ></v-icon>
                          <v-icon v-if="column.removable" icon="$close" @click="() => remove(column.key)"></v-icon>
                        </div>
                      </th>
                    </template>
                  </tr>
                </template>

                <template #item.coords="{ item }">
                  <div class="d-flex text-right" style="font-variant-numeric: tabular-nums">
                    <div class="inline-edit-group mr-2">
                      <label class="input-before">D<sub>x</sub></label>
                      <div
                        v-if="
                          projStore.loadCase.solved &&
                          projStore.beams.some((element) => element.nodes.includes(item.label))
                        "
                        class="inline-edit fw pl-1"
                        v-html="
                          appStore.formatResultHTML(
                            appStore.convertDisplacement(
                              withoutRoundOff(
                                item.getUnknowns(useProjectStore().loadCase, [DofID.Dx]),
                                scales.displacement
                              )
                            )
                          )
                        "
                      />
                      <div v-else class="inline-edit fw pl-1" v-html="appStore.formatResultHTML(0)"></div>
                      <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Displacement)"></div>
                    </div>
                    <div class="inline-edit-group mr-2">
                      <label class="input-before"
                        >D<sub>{{ appStore.axes.v }}</sub></label
                      >
                      <div
                        v-if="
                          projStore.loadCase.solved &&
                          projStore.beams.some((element) => element.nodes.includes(item.label))
                        "
                        class="inline-edit fw pl-1"
                        v-html="
                          appStore.formatResultHTML(
                            appStore.vertical(
                              appStore.convertDisplacement(
                                withoutRoundOff(
                                  item.getUnknowns(useProjectStore().loadCase, [DofID.Dz]),
                                  scales.displacement
                                )
                              )
                            )
                          )
                        "
                      />
                      <div v-else class="inline-edit fw pl-1" v-html="appStore.formatResultHTML(0)"></div>
                      <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Displacement)"></div>
                    </div>
                    <div class="inline-edit-group mr-2">
                      <label class="input-before"
                        >R<sub>{{ appStore.axes.r }}</sub></label
                      >
                      <div
                        v-if="
                          projStore.loadCase.solved &&
                          projStore.beams.some((element) => element.nodes.includes(item.label))
                        "
                        class="inline-edit fw pl-1"
                        v-html="
                          appStore.formatResultHTML(
                            withoutRoundOff(item.getUnknowns(useProjectStore().loadCase, [DofID.Ry]), scales.rotation)
                          )
                        "
                      />
                      <div v-else class="inline-edit fw pl-1" v-html="appStore.formatResultHTML(0)"></div>
                      <div class="input-after" v-html="formatMeasureAsHTML(appStore.units.Angle)"></div>
                    </div>
                  </div>
                </template>
              </v-data-table-virtual>
            </v-window-item>
            <v-window-item value="elements" :transition="false" :reverse-transition="false">
              <v-data-table-virtual
                v-if="appStore.bottomBarTab === 'tab-results'"
                :key="settledHeight"
                item-height="36"
                :headers="headers.results2"
                :items="useProjectStore().loadCase.solved ? elements : []"
                density="compact"
                :height="props.height - 36 - 30"
                fixed-header
                mobile-breakpoint="0"
                item-key="label"
                sort-asc-icon="mdi-menu-up"
                sort-desc-icon="mdi-menu-down"
              >
                <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
                  <tr>
                    <template v-for="column in columns" :key="column.key">
                      <th
                        :class="{ 'v-data-table__th--sorted': isSorted(column) }"
                        class="v-data-table__td v-data-table-column--align-start v-data-table__th v-data-table__th--sortable"
                      >
                        <div class="v-data-table-header__content">
                          <div class="cursor-pointer" @click="() => toggleSort(column)">
                            {{ capitalize($t(column.title)) }}
                            <span
                              v-if="column.units"
                              class="font-weight-regular"
                              v-html="`[${formatMeasureAsHTML(appStore.units[column.units])}]`"
                            ></span>
                          </div>
                          <HelpTip v-if="column.help" :topic="column.help" location="top" />
                          <v-icon
                            v-if="column.sortable"
                            :icon="getSortIcon(column)"
                            class="v-data-table-header__sort-icon"
                          ></v-icon>
                          <v-icon v-if="column.removable" icon="$close" @click="() => remove(column.key)"></v-icon>
                        </div>
                      </th>
                    </template>
                  </tr>
                </template>
                <template #item.end_forces="{ item }">
                  <div class="d-flex" style="font-variant-numeric: tabular-nums">
                    <div
                      v-for="(f, i) in item.computeEndForces(useProjectStore().loadCase)"
                      :key="i"
                      class="inline-edit-group mr-2"
                    >
                      <label class="input-before">
                        {{ nameBeamForce(i) }}<sub>{{ i < 3 ? '12' : '21' }}</sub>
                      </label>
                      <div
                        v-if="projStore.loadCase.solved"
                        class="inline-edit fw pl-1"
                        v-html="
                          appStore.formatResultHTML(
                            nameBeamForce(i) === 'M'
                              ? appStore.convertMoment(withoutRoundOff(f.value, scales.moment))
                              : i % 3 === 1
                                ? appStore.vertical(appStore.convertForce(withoutRoundOff(f.value, scales.force)))
                                : appStore.convertForce(withoutRoundOff(f.value, scales.force))
                          )
                        "
                      />
                      <div v-else class="inline-edit fw pl-1">-</div>
                      <div
                        v-if="nameBeamForce(i) !== 'M'"
                        class="input-after"
                        v-html="formatMeasureAsHTML(appStore.units.Force)"
                      ></div>
                      <div v-else class="input-after" v-html="formatMeasureAsHTML(appStore.units.Moment)"></div>
                    </div>
                  </div>
                </template>
              </v-data-table-virtual>
            </v-window-item>
          </v-window>
        </template>
        <ModesTable v-else :height="props.height - 36" />
      </v-window-item>
    </v-window>
    <v-snackbar
      v-model="exportFeedbackVisible"
      :color="exportFeedbackType === 'error' ? 'error' : 'primary'"
      timeout="2600"
    >
      {{ $t(exportFeedbackMessage) }}
    </v-snackbar>
  </div>
</template>

<script setup lang="ts">
import { parseNumberInput } from '@/utils/numberInput';
import { useTools } from '@/utils/useTools';
import { axisMark } from '@/utils/nodalLcs';
import { formatDisplacementLabel } from '@/utils/numberDisplay';
import {
  Node,
  Element,
  Material,
  CrossSection,
  LoadCase,
  BeamElementUniformEdgeLoad,
  BeamElementTrapezoidalEdgeLoad,
  BeamConcentratedLoad,
  BeamTemperatureLoad,
  BeamConcentratedDeformation,
  NodalLoad,
} from '@edubeam/fem';

import { onMounted, computed, reactive, ref, watch } from 'vue';
import { useProjectStore } from '../store/project';
import { useAppStore } from '../store/app';
import { MouseMode } from '../mouse';
import {
  capitalize,
  changeItem,
  changeLabel,
  changeLoadTarget,
  changeNodeLcsAngle,
  changeSetArrayItem,
  checkNumber,
  deleteCrossSection,
  deleteElement,
  executeModelMutationWithUndo,
  deleteElementLoad,
  deleteMaterial,
  deleteNodalLoad,
  deleteNode,
  deletePrescribedDisplacement,
  formatScientificNumber,
  nodeLcsAngle,
  setUnsolved,
  swapNodes,
  changeElementNode,
  changeElementProperty,
  toggleArray,
  toggleBoolean,
  toggleSet,
  nameBeamForce,
  loadType,
  positionAlongBeam,
} from '../utils';
import { DofID, Beam2D, PrescribedDisplacement, type Load } from '@edubeam/fem';
import { formatMeasureAsHTML } from '../SVGUtils';
import {
  buildResultsTsv,
  downloadResultsCsv,
  resultScales,
  resultUnitsFromStore,
  withoutRoundOff,
} from '../utils/exportResults';

import HelpTip from './HelpTip.vue';
import SupportPicker from './SupportPicker.vue';
import { setSupportType } from '@/utils/supports';
import type { HelpTopicKey } from '../utils/helpTopics';

import { openModal } from 'jenesius-vue-modal';
import AddNodalLoad from './dialogs/AddNodalLoad.vue';
import AddElementLoad from './dialogs/AddElementLoad.vue';
import EditNodalLoad from './dialogs/EditNodalLoad.vue';
import EditElementLoad from './dialogs/EditElementLoad.vue';
import AddElementDialog from './dialogs/AddElement.vue';
import AddNodeDialog from './dialogs/AddNode.vue';
import { deviceHasHover } from '@/utils/pointer';
import AddMaterialDialog from './dialogs/AddMaterial.vue';
import AddCrossSectionDialog from './dialogs/AddCrossSection.vue';
import MaterialLibraryDialog from './dialogs/MaterialLibrary.vue';
import CrossSectionLibraryDialog from './dialogs/CrossSectionLibrary.vue';
import PolygonSectionEditor from './dialogs/PolygonSectionEditor.vue';
import SectionThumbnail from './SectionThumbnail.vue';
import EntitySelect from './EntitySelect.vue';
import '@/types/crossSection';
import EditNode from './dialogs/EditNode.vue';

import { useLayoutStore } from '@/store/layout';
import ElementMatrices from '@/components/ElementMatrices.vue';
import { useViewerStore } from '@/store/viewer';
import MassesTable from './modal/MassesTable.vue';
import MassDialog from './dialogs/MassDialog.vue';
import ModesTable from './modal/ModesTable.vue';
import { float2String } from '../utils/index';
import { LOAD_CONFIG } from './dialogs/ElementLoadForm';
import { inPlaneValues } from '@/utils/dofValues';

import { useI18n } from 'vue-i18n';
const { t } = useI18n();

const appStore = useAppStore();
const viewerStore = useViewerStore();

/**
 * A tab opens the bar on itself; the open tab, pressed again, closes the bar - as a panel's tabs do
 * in other programs. Set here rather than by the tabs' own model, which can only select.
 */
const onTab = (tab: string) => {
  if (appStore.bottomBarOpen && appStore.bottomBarTab === tab) {
    appStore.bottomBarOpen = false;
    return;
  }
  appStore.bottomBarTab = tab;
  appStore.bottomBarOpen = true;
};

/**
 * Where along its beam a concentrated load or deformation sits.
 *
 * There is no such place as past the end: the solver splits the beam at that distance, and a split
 * outside it leaves a segment of negative length. Typed past either end it goes to that end, and the
 * box is rewritten to say where it went - the dialogs refuse such a value and print why, but an
 * inline box has nowhere to put a reason.
 */
/** What the distance box will take, for its native tooltip: the beam this load is on, end to end. */
const loadPositionRange = (load: BeamConcentratedLoad | BeamConcentratedDeformation) => {
  const beam = useProjectStore().solver.domain.elements.get(load.target) as Beam2D | undefined;
  const length = beam ? appStore.convertLength(beam.computeGeo().l) : 0;

  // written the way the box itself writes the number, not the way results are written
  return `0 - ${Math.round(length * 1e3) / 1e3} ${appStore.units.Length}`;
};

const setLoadPosition = (load: BeamConcentratedLoad | BeamConcentratedDeformation, el: HTMLInputElement) => {
  const beam = useProjectStore().solver.domain.elements.get(load.target) as Beam2D | undefined;
  const length = beam ? beam.computeGeo().l : 0;
  // What cannot be read - an empty field included - leaves the load where it was, as in the other
  // inline boxes; positionAlongBeam keeps the current position for NaN.
  const placed = positionAlongBeam(appStore.convertInverseLength(parseNumberInput(el.value)), length, load.values[3]);

  executeModelMutationWithUndo(() => {
    setUnsolved();
    load.values[3] = placed;
  });

  el.value = String(appStore.convertLength(placed));
};

const projStore = useProjectStore();
const layoutStore = useLayoutStore();

/** What counts as round-off in the results tables: measured against the solved model, once per solve. */
const scales = computed(() => resultScales(projStore.solver, projStore.loadCase));

/**
 * The virtual tables work their visible window out from a height they measure once and then learn
 * about through a ResizeObserver. Dragging the bar taller does not reliably reach that path, so the
 * table keeps showing the rows the short bar held. Remounting it on the settled height sidesteps
 * the whole question: a fresh table measures the size it is actually given.
 *
 * Settled, not live: a drag reports continuously, and remounting per pixel would be absurd.
 */
const settledHeight = ref(0);
let settleTimer: ReturnType<typeof setTimeout> | undefined;

const props = defineProps({
  height: {
    type: Number,
    default: 231,
  },
});

// Element loads store SI values; which unit they map to depends on the load type
// (forces for F/f, lengths for D, moments for M, radians for R, temperatures for T).
const loadConfig = (load: Load) => LOAD_CONFIG[loadType(load)] ?? LOAD_CONFIG.udl;
const elementLoadToMain = (load: Load, value: number) => loadConfig(load).toMain(appStore, value);
const elementLoadToMoment = (load: Load, value: number) => loadConfig(load).toMoment(appStore, value);
const elementLoadFromMain = (load: Load) => (value: number) => loadConfig(load).fromMain(appStore, value);
const elementLoadFromMoment = (load: Load) => (value: number) => loadConfig(load).fromMoment(appStore, value);
const elementLoadMainUnits = (load: Load) => loadConfig(load).getMainUnits(appStore);
const elementLoadMomentUnits = (load: Load) => loadConfig(load).getMomentUnits(appStore);

// A displacement can only be prescribed on a DOF the node actually constrains, so the
// other components stay read-only here just as they are in the add/edit dialogs.
onMounted(() => {
  // Enter or Escape in a field leaves it, which commits an inline edit. Only a field: blurring
  // whatever has focus threw keyboard users off every button and card they pressed Enter on.
  window.addEventListener('keydown', (e) => {
    const field = document.activeElement;
    if ((e.key === 'Escape' || e.key === 'Enter') && field instanceof HTMLInputElement) field.blur();
  });
});

const nodes = computed(() => {
  const nodeVals = useProjectStore().solver.domain.nodes.values();
  const display: Node[] = [];
  const displaySelected: Node[] = [];

  for (const node of nodeVals) {
    if (useProjectStore().selection2.nodes.includes(node.label)) {
      displaySelected.push(node);
    } else {
      display.push(node);
    }
  }

  //if (projStore.selection.type === "node") {
  //  display = display.filter((e) => e.label === projStore.selection.label);
  //}

  const sortDisplay = display.sort((a, b) => ('' + a.label).localeCompare(b.label, undefined, { numeric: true }));
  const sortDisplaySelected = displaySelected.sort((a, b) =>
    ('' + a.label).localeCompare(b.label, undefined, { numeric: true })
  );

  return [...sortDisplaySelected, ...sortDisplay];
});

const elements = computed(() => {
  const elements = useProjectStore().solver.domain.elements.values();

  const display: Element[] = [];
  const displaySelected: Element[] = [];

  for (const element of elements) {
    if (useProjectStore().selection2.elements.includes(element.label)) {
      displaySelected.push(element);
    } else {
      display.push(element);
    }
  }

  // if (projStore.selection.type === "element") {
  //   display = display.filter((e) => e.label === projStore.selection.label);
  // }

  const sortDisplay = display.sort((a, b) => ('' + a.label).localeCompare(b.label, undefined, { numeric: true }));
  const sortDisplaySelected = displaySelected.sort((a, b) =>
    ('' + a.label).localeCompare(b.label, undefined, { numeric: true })
  );

  return [...sortDisplaySelected, ...sortDisplay];
});

/** How many loads are in the model but not counted, which is worth saying out loud. */
const switchedOffLoads = computed(() => loads.value.filter((row) => !row.ref.active).length);

/**
 * Where a trapezoidal load starts and stops on its element.
 *
 * Empty means the whole element, which is what these loads were before they could be given a
 * position. Typed past either end it goes to that end, and the box is rewritten to say where it
 * went; nonsense leaves it as it was.
 */
const elementLengthOf = (load: BeamElementTrapezoidalEdgeLoad) => {
  const element = useProjectStore().solver.domain.elements.get(load.target) as Beam2D | undefined;

  return element ? element.computeGeo().l : 0;
};

const loadSpanDisplay = (load: BeamElementTrapezoidalEdgeLoad, end: 'from' | 'to') =>
  load[end] === undefined ? '' : appStore.convertLength(load[end] as number);

const loadSpanRange = (load: BeamElementTrapezoidalEdgeLoad) =>
  `0 - ${Math.round(appStore.convertLength(elementLengthOf(load)) * 1e3) / 1e3} ${appStore.units.Length}`;

const setLoadSpan = (load: BeamElementTrapezoidalEdgeLoad, end: 'from' | 'to', el: HTMLInputElement) => {
  const length = elementLengthOf(load);
  const text = el.value.replace(/\s/g, '').replace(',', '.');

  if (text === '') {
    executeModelMutationWithUndo(() => {
      setUnsolved();
      load[end] = undefined;
    });

    solve();
    el.value = '';
    return;
  }

  const typed = appStore.convertInverseLength(parseFloat(text));

  if (Number.isNaN(typed)) {
    el.value = String(loadSpanDisplay(load, end));
    return;
  }

  const placed = Math.min(Math.max(typed, 0), length);

  executeModelMutationWithUndo(() => {
    setUnsolved();
    load[end] = placed;

    // the other end follows rather than letting the load turn itself inside out
    if (end === 'from' && load.to !== undefined && load.to < placed) load.to = placed;
    if (end === 'to' && load.from !== undefined && load.from > placed) load.from = placed;
  });

  solve();
  el.value = String(appStore.convertLength(placed));
};

const loads = computed(() => {
  const items = [useProjectStore().loadCase];
  const display: {
    target: number;
    type: string;
    /** Position in the list the load lives in, which is what the edit dialogs take. */
    index: number;
    loadCase: LoadCase;
    values: unknown;
    ref:
      | BeamElementUniformEdgeLoad
      | BeamElementTrapezoidalEdgeLoad
      | BeamConcentratedLoad
      | BeamConcentratedDeformation
      | NodalLoad
      | PrescribedDisplacement;
  }[] = [];

  for (const item of items) {
    for (const [index, load] of item.elementLoadList.entries()) {
      display.push({
        target: load.target,
        type: 'element',
        index,
        loadCase: item,
        values: load.values,
        ref: load,
      });
    }

    for (const [index, load] of item.prescribedBC.entries()) {
      display.push({
        target: load.target,
        type: 'prescribed',
        index,
        loadCase: item,
        values: load.prescribedValues,
        ref: load,
      });
    }

    for (const [index, load] of item.nodalLoadList.entries()) {
      display.push({
        target: load.target,
        type: 'node',
        index,
        loadCase: item,
        values: load.values,
        ref: load,
      });
    }
  }

  // Selected first, as the nodes and elements tables do: clicking a load in the drawing opens this
  // tab, and the row it opened for should not be somewhere down a list of every load in the model.
  return [...display.filter(isLoadSelected), ...display.filter((row) => !isLoadSelected(row))];
});

/** A load is selected by its position in the list it lives in, one list per kind. */
const isLoadSelected = (row: { type: string; index: number }) => {
  const selection = useProjectStore().selection2;

  if (row.type === 'element') return selection.elementLoads.includes(row.index);
  if (row.type === 'prescribed') return selection.prescribedBC.includes(row.index);

  return selection.nodalLoads.includes(row.index);
};

/**
 * Which icon a row's type draws, and the word it stands for - the same $t keys the row used to
 * write out in full, so the meaning does not fork between the tooltip and what the icon replaced.
 */
/** A displacement can only be prescribed in a DOF that is supported (constrained) at the target node. */
const isDofSupported = (target: number, dof: DofID) => {
  return projStore.solver.domain.nodes.get(target)?.bcs.has(dof) ?? false;
};

const loadTypeKey = (item: (typeof loads.value)[number]) => {
  if (item.type === 'node') return 'node';
  if (item.type === 'prescribed') return 'prescribed';

  if (item.ref instanceof BeamElementUniformEdgeLoad) return 'udl';
  if (item.ref instanceof BeamElementTrapezoidalEdgeLoad) return 'trapezoidal';
  if (item.ref instanceof BeamConcentratedLoad) return 'concentrated';
  if (item.ref instanceof BeamConcentratedDeformation) return 'concentrated_deformation';
  if (loadType(item.ref) === 'temperature') return 'temperature';

  return 'concentrated_deformation';
};

const loadTypeLabel = (item: (typeof loads.value)[number]) => {
  const key = loadTypeKey(item);

  if (key === 'node') return t('loads.nodalLoad');
  if (key === 'prescribed') return t('loads.prescribedDisplacement');

  return t(`loadType.${key}`);
};

function loadRowProps(item) {
  const classes = [isLoadSelected(item.item) ? 'selected' : '', item.item.ref.active ? '' : 'load-off']
    .filter(Boolean)
    .join(' ');

  return classes ? { class: classes } : undefined;
}

/**
 * Switching a load off, and naming one.
 *
 * Both are changes to the model: they go through the undo history, and the first one changes what
 * the solve will find, so the results are dropped and asked for again.
 */
const setLoadActive = (load: { active: boolean }, active: boolean) => {
  executeModelMutationWithUndo(() => {
    setUnsolved();
    load.active = active;
  });

  solve();
};

const setLoadLabel = (load: { label: string }, el: HTMLInputElement) => {
  const name = el.value.trim();

  if (name === load.label) return;

  executeModelMutationWithUndo(() => {
    load.label = name;
  });

  el.value = name;
};

/**
 * The pencil beside a load row, opening the dialog that already serves it.
 *
 * A nodal force and a prescribed displacement share one dialog, which tells them apart by `type`;
 * an element load has its own. All three take the position of the load in its list, not the row.
 */
const openLoadEditor = (type: string, index: number) => {
  if (type === 'element') {
    openModal(EditElementLoad, { index });
    return;
  }

  openModal(EditNodalLoad, { index, type: type === 'prescribed' ? 'displacement' : 'force' });
};

type ElementLoadValues = BeamElementUniformEdgeLoad | BeamConcentratedLoad | BeamTemperatureLoad;

/**
 * The same two inputs serve uniform, concentrated and temperature loads, and each carries a
 * different quantity: an intensity (force per length), a force, and a temperature difference.
 */
const elementLoadDisplayValue = (load: ElementLoadValues, index: number) => {
  const type = loadType(load);

  if (type === 'temperature') return appStore.convertTemperature(load.values[index]);
  // Index 1 is the vertical (z) component of a force load.
  const orient = index === 1 ? appStore.vertical : (v: number) => v;
  if (type === 'udl') return orient(appStore.convertForceDistance(load.values[index]));

  return orient(appStore.convertForce(load.values[index]));
};

const elementLoadInverseConverter = (load: ElementLoadValues, index: number) => {
  const type = loadType(load);

  if (type === 'temperature') return appStore.convertInverseTemperature;
  const orient = index === 1 ? appStore.vertical : (v: number) => v;
  if (type === 'udl') return (v: number) => orient(appStore.convertInverseForceDistance(v));

  return (v: number) => orient(appStore.convertInverseForce(v));
};

const materials = computed(() => {
  const items = useProjectStore().solver.domain.materials.values();
  const display: Material[] = [];

  for (const item of items) {
    display.push(item);
  }

  return display;
});

const crossSections = computed(() => {
  const items = useProjectStore().solver.domain.crossSections.values();
  const display: CrossSection[] = [];

  for (const item of items) {
    display.push(item);
  }

  return display;
});

function nodeRowProps(item) {
  if (useProjectStore().selection2.nodes.includes(item.item.label)) {
    return { class: 'selected' };
  }
}

function elementRowProps(item) {
  if (useProjectStore().selection2.elements.includes(item.item.label)) {
    return { class: 'selected' };
  }
}

interface NodeLoadChip {
  /** Index in the list the load lives in, which is what the edit dialog takes. */
  index: number;
  type: 'force' | 'displacement';
  text: string;
}

/**
 * Everything applied to a node: nodal forces and prescribed displacements alike. Both open the same
 * edit dialog, which tells them apart by `type`.
 */
/** Chip values as the drawing labels write them: the locale's decimals, no floating-point round-off. */
const shown = (value: number) => appStore.numberFormatter.format(value);
const shownDisplacement = (value: number) => formatDisplacementLabel(value, appStore.numberFormatter);
/** Between a chip's values: a semicolon where the comma is the decimal mark, so "5,00, 12,35" can't happen. */
const chipSeparator = () => (appStore.numberFormatter.format(1.5).includes(',') ? '; ' : ', ');

/** A node's masses as the Nodes table writes them, m with its unit */
const nodeMassChips = (item: Node): { index: number; text: string }[] =>
  useProjectStore()
    .solver.loadCases[0].nodalMassList.map((m, index) => ({ m, index }))
    .filter(({ m }) => m.target === item.label)
    .map(({ m, index }) => ({ index, text: `m = ${shown(appStore.convertMass(m.mass))} ${appStore.units.Mass}` }));

/** An element's masses per length, μ with its unit */
const elementMassChips = (item: { label: string }): { index: number; text: string }[] =>
  useProjectStore()
    .solver.loadCases[0].elementMassList.map((m, index) => ({ m, index }))
    .filter(({ m }) => m.target === item.label)
    .map(({ m, index }) => ({
      index,
      text: `μ = ${shown(appStore.convertMassDistance(m.mass))} ${appStore.units.MassDistance}`,
    }));

const nodeLoadChips = (item: Node): NodeLoadChip[] => {
  const loadCase = useProjectStore().loadCase;
  const chips: NodeLoadChip[] = [];

  loadCase.nodalLoadList.forEach((nl, index) => {
    if (nl.target !== item.label) return;

    const tmp = [];
    const mark = axisMark(item, nl.lcs);
    if (DofID.Dx in nl.values && Math.abs(nl.values[DofID.Dx]) > 1e-12)
      tmp.push(`F<sub>x${mark}</sub> = ` + shown(appStore.convertForce(nl.values[DofID.Dx])));
    if (DofID.Dz in nl.values && Math.abs(nl.values[DofID.Dz]) > 1e-12)
      tmp.push(
        `F<sub>${appStore.axes.v}${mark}</sub> = ` +
          shown(appStore.vertical(appStore.convertForce(nl.values[DofID.Dz])))
      );
    if (DofID.Ry in nl.values && Math.abs(nl.values[DofID.Ry]) > 1e-12)
      tmp.push(`M<sub>${appStore.axes.r}</sub> = ` + shown(appStore.convertMoment(nl.values[DofID.Ry])));

    chips.push({ index, type: 'force', text: tmp.join(chipSeparator()) });
  });

  loadCase.prescribedBC.forEach((bc, index) => {
    if (bc.target !== item.label) return;

    const values = bc.prescribedValues;
    const tmp = [];
    // Along the support's own axes, which a turned support marks with a prime
    const mark = axisMark(item, true);
    // Displacements are lengths; a prescribed rotation is stored and shown in radians.
    if (DofID.Dx in values && Math.abs(values[DofID.Dx]) > 1e-12)
      tmp.push(`D<sub>x${mark}</sub> = ` + shownDisplacement(appStore.convertDisplacement(values[DofID.Dx])));
    if (DofID.Dz in values && Math.abs(values[DofID.Dz]) > 1e-12)
      tmp.push(
        `D<sub>${appStore.axes.v}${mark}</sub> = ` +
          shownDisplacement(appStore.vertical(appStore.convertDisplacement(values[DofID.Dz])))
      );
    if (DofID.Ry in values && Math.abs(values[DofID.Ry]) > 1e-12)
      tmp.push(`R<sub>${appStore.axes.r}</sub> = ` + shownDisplacement(values[DofID.Ry]));

    chips.push({ index, type: 'displacement', text: tmp.join(chipSeparator()) });
  });

  return chips;
};

const formatElementLoadsAtElement = (item: Beam2D): [number, string][] => {
  const nls = useProjectStore()
    .loadCase.elementLoadList.map((nl, index) => {
      return {
        type: loadType(nl),
        index,
        target: nl.target,
        ref: nl,
      };
    })
    .filter((nl) => nl.target === item.label);

  return nls.map((nl) => {
    const tmp = [];

    const LABEL_MAP: Record<string, string> = {
      concentrated: 'F',
      concentrated_deformation: 'D',
    };

    const ff = LABEL_MAP[nl.type] ?? 'f';
    // deformations are lengths and rotations, so the label goes through the load type's
    // own converters rather than assuming forces
    const toMain = (v: number) => elementLoadToMain(nl.ref, v);
    const toMoment = (v: number) => elementLoadToMoment(nl.ref, v);

    if (nl.type === 'temperature' && 'values' in nl.ref) {
      if (Math.abs(nl.ref.values[0]) > 1e-12)
        tmp.push(t('loads.temperatureDeltaTs') + ' = ' + shown(toMain(nl.ref.values[0])));
      if (Math.abs(nl.ref.values[1]) > 1e-12)
        tmp.push(t('loads.temperatureDeltaTbt') + ' = ' + shown(toMoment(nl.ref.values[1])));
    } else if (nl.type === 'trapezoidal' && nl.ref instanceof BeamElementTrapezoidalEdgeLoad) {
      const startFx = nl.ref.startValues[0];
      const endFx = nl.ref.endValues[0];
      const startFz = nl.ref.startValues[1];
      const endFz = nl.ref.endValues[1];
      if (Math.abs(startFx) > 1e-12 || Math.abs(endFx) > 1e-12) {
        tmp.push(`${ff}<sub>x</sub> = ${shown(toMain(startFx))} → ${shown(toMain(endFx))}`);
      }
      if (Math.abs(startFz) > 1e-12 || Math.abs(endFz) > 1e-12) {
        const startText = shown(appStore.vertical(toMain(startFz)));
        const endText = shown(appStore.vertical(toMain(endFz)));
        tmp.push(`${ff}<sub>${appStore.axes.v}</sub> = ${startText} → ${endText}`);
      }
    } else if ('values' in nl.ref) {
      if (Math.abs(nl.ref.values[0]) > 1e-12) tmp.push(ff + '<sub>x</sub> = ' + shown(toMain(nl.ref.values[0])));
      if (Math.abs(nl.ref.values[1]) > 1e-12)
        tmp.push(`${ff}<sub>${appStore.axes.v}</sub> = ` + shown(appStore.vertical(toMain(nl.ref.values[1]))));
      // without this a moment-only load renders an empty chip
      if (nl.type === 'concentrated' && Math.abs(nl.ref.values[2] ?? 0) > 1e-12)
        tmp.push(`M<sub>${appStore.axes.r}</sub> = ` + shown(toMoment(nl.ref.values[2])));
      if (nl.type === 'concentrated_deformation' && Math.abs(nl.ref.values[2] ?? 0) > 1e-12)
        tmp.push(`R<sub>${appStore.axes.r}</sub> = ` + shown(toMoment(nl.ref.values[2])));
    }
    return [nl.index, tmp.join(chipSeparator())];
  });
};

// The button that starts a placing mode also leaves it, for touch where there is no Esc key: the
// drawing's tools, as its tool rail chooses them
const { choose: chooseTool } = useTools();

const tabs = reactive([
  {
    id: 'nodes',
    title: 'tabs.nodes',
    icon: 'mdi-square-medium-outline',
    count: () => projStore.solver.domain.nodes.size,
  },
  {
    id: 'elements',
    title: 'tabs.elements',
    icon: 'mdi-vector-line',
    count: () => projStore.solver.domain.elements.size,
  },
  {
    id: 'loads',
    title: 'tabs.loads',
    icon: 'mdi-arrow-down-thin',
    // The loads on show: the masses in the modal analysis
    count: () => {
      const lc = projStore.loadCase;
      return viewerStore.analysis === 'modal'
        ? lc.nodalMassList.length + lc.elementMassList.length
        : lc.nodalLoadList.length + lc.elementLoadList.length + lc.prescribedBC.length;
    },
  },
  { id: 'mats', title: 'tabs.materials', icon: 'mdi-texture-box', count: () => projStore.solver.domain.materials.size },
  {
    id: 'cs',
    title: 'tabs.crossSections',
    icon: 'mdi-pentagon-outline',
    count: () => projStore.solver.domain.crossSections.size,
  },
  {
    id: 'results',
    title: 'tabs.results',
    icon: 'mdi-numeric',
  },
]);

watch(
  () => props.height,
  (height) => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => (settledHeight.value = height), 150);
  },
  { immediate: true }
);

const exportFeedbackVisible = ref(false);
const exportFeedbackType = ref<'success' | 'error'>('success');
const exportFeedbackMessage = ref('results.copied');

const notifyExport = (message: string, type: 'success' | 'error' = 'success') => {
  exportFeedbackMessage.value = message;
  exportFeedbackType.value = type;
  exportFeedbackVisible.value = true;
};

const exportResults = () => {
  downloadResultsCsv(projStore.solver, resultUnitsFromStore(appStore));
};

/** Tab separated so the two result tables paste straight into spreadsheet cells. */
const copyResults = async () => {
  try {
    await navigator.clipboard.writeText(buildResultsTsv(projStore.solver, resultUnitsFromStore(appStore)));
    notifyExport('results.copied');
  } catch (e) {
    console.error(e);
    notifyExport('results.copyFailed', 'error');
  }
};

// The bottom bar carries a single help icon that follows the open tab.
const tabHelpTopics: Record<string, HelpTopicKey> = {
  nodes: 'nodes',
  elements: 'elements',
  loads: 'loads',
  mats: 'materials',
  cs: 'crossSections',
  results: 'results',
};

const activeHelpTopic = computed<HelpTopicKey>(
  () => tabHelpTopics[String(appStore.bottomBarTab).replace('tab-', '')] ?? 'nodes'
);

const headers = reactive({
  nodes: [
    {
      title: 'common.node',
      key: 'label',
      width: 100,
    },
    {
      title: 'common.coords',
      units: 'Length',
      key: 'coords',
      width: 200,
    },
    {
      title: 'dofs.bcs',
      help: 'supports',
      key: 'bcs',
      width: 296,
      sortable: false,
    },
    {
      title: 'common.loads',
      key: 'loads',
      sortable: false,
    },
    {
      title: 'common.actions',
      key: 'actions',
      sortable: false,
    },
  ],
  elements: [
    {
      title: 'common.element',
      key: 'label',
      width: 100,
    },
    {
      title: 'common.type',
      key: 'type',
      width: 100,
    },
    {
      title: 'common.nodes',
      key: 'nodes',
      width: 240,
    },
    {
      title: 'common.material',
      key: 'material',
      width: 140,
    },
    {
      title: 'common.crossSection',
      key: 'cs',
      width: 140,
    },
    {
      title: 'common.endHinges',
      help: 'hinges',
      key: 'hinges[0]',
      width: 140,
      sortable: false,
    },
    /*{
      title: "common.massMatrix",
      key: "diagonalMassMatrix",
      width: 180,
    },*/
    {
      title: 'common.loads',
      key: 'loads',
      width: 260,
      sortable: false,
    },
    {
      title: 'common.actions',
      key: 'actions',
      sortable: false,
    },
  ],
  loads: [
    {
      title: 'loads.active',
      key: 'active',
      width: 48,
      sortable: false,
    },
    {
      title: 'common.name',
      key: 'label',
      width: 120,
      sortable: false,
    },
    {
      title: 'common.type',
      key: 'type',
      width: 44,
    },
    {
      title: 'common.target',
      key: 'target',
      width: 140,
    },
    {
      title: 'common.components',
      help: 'signConvention',
      key: 'load.values',
      //width: 420,
      sortable: false,
    },
    {
      title: 'common.actions',
      key: 'actions',
      sortable: false,
    },
  ],
  materials: [
    {
      title: 'common.material',
      key: 'label',
      width: 100,
    },
    {
      title: 'material.e',
      tooltip: 'tooltip.material.e',
      units: 'Pressure',
      key: 'e',
      width: 160,
    },
    {
      title: 'material.g',
      tooltip: 'tooltip.material.g',
      units: 'Pressure',
      key: 'g',
      width: 160,
    },
    {
      title: 'material.alphaT',
      tooltip: 'tooltip.material.alphaT',
      units: 'ThermalExpansion',
      key: 'alpha',
      width: 120,
    },
    // {
    //   title: "material.density",
    //   tooltip: "tooltip.material.density",
    //   key: "d",
    //   width: 120,
    // },
    {
      title: 'common.actions',
      key: 'actions',
      sortable: false,
    },
  ],
  crossSections: [
    {
      title: 'dialogs.polygonSection.shape',
      key: 'shape',
      width: 48,
      sortable: false,
    },
    {
      title: 'common.crossSection',
      key: 'label',
      width: 100,
    },
    {
      title: 'crossSection.area',
      units: 'Area',
      key: 'a',
      width: 160,
    },

    {
      title: 'crossSection.iy',
      units: 'AreaM2',
      key: 'iy',
      width: 160,
    },
    {
      title: 'crossSection.h',
      units: 'SectionLength',
      key: 'h',
      width: 160,
    },
    {
      title: 'crossSection.k',
      key: 'k',
      width: 160,
    },
    {
      title: 'common.actions',
      key: 'actions',
      sortable: false,
    },
  ],
  results: [
    {
      title: 'common.node',
      key: 'label',
      width: 100,
    },
    {
      title: 'results.results',
      key: 'coords',
      sortable: false,
    },
  ],
  results2: [
    {
      title: 'common.element',
      key: 'label',
      width: 100,
    },
    {
      title: 'results.end_forces',
      help: 'endForces',
      key: 'end_forces',
      sortable: false,
    },
  ],
});
</script>

<style scoped lang="scss">
/* The icon that stands in for the type column's word, sized to the row and centred in it. */
.load-type-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  color: rgba(0, 0, 0, 0.7);
}

/* the temperature glyph, set beside the drawn icons rather than as one itself */
.load-type-glyph {
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}

/* A load switched off is still there to be read and edited; it just does not count. */
:deep(tr.load-off) {
  color: rgba(0, 0, 0, 0.42);

  .inline-edit,
  .input-before,
  .input-after,
  .load-type-icon {
    color: rgba(0, 0, 0, 0.42);
  }
}
</style>
