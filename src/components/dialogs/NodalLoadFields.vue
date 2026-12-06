<template>
  <!-- On a turned node a force can be given in its own axes; a settlement always is -->
  <v-btn-toggle
    v-if="loadType === 'force' && turnedNode"
    :model-value="inNodeAxes"
    class="axes-toggle mb-2"
    color="primary"
    density="compact"
    variant="outlined"
    divided
    mandatory
    @update:model-value="setInNodeAxes"
  >
    <v-btn :value="false" size="small">{{ $t('loads.globalAxes') }}</v-btn>
    <v-btn :value="true" size="small">{{ $t('loads.nodeAxes') }}</v-btn>
  </v-btn-toggle>
  <p v-if="loadType === 'displacement' && turnedNode" class="axes-note mb-2">{{ $t('loads.alongSupportAxes') }}</p>
  <v-row no-gutters>
    <v-col cols="6" align-self="center">
      <div class="d-flex justify-center">
        <Vector2DHelper
          :fx="realFx"
          :fz="realFz"
          :my="realMy"
          :type="loadType === 'force' ? 'force' : 'displacement'"
          :label="nodeId"
          :axes-angle="axesAngle"
        />
      </div>
    </v-col>

    <v-col cols="6">
      <v-row no-gutters>
        <v-col cols="12">
          <v-select
            v-model="nodeId"
            :items="projectStore.nodes"
            item-title="label"
            item-value="label"
            :label="$t('common.node')"
            hide-details="auto"
            required
            :disabled="disableNodeSelect"
            :autofocus="disableNodeSelect"
          />
        </v-col>
        <!-- Which reaction's influence line: each has its own movement -->
        <v-btn-toggle
          v-if="loadType === 'displacement' && appStore.workspace === 'influence'"
          :model-value="settled"
          class="my-2"
          density="compact"
          variant="outlined"
          color="primary"
          divided
          data-test="settled-reaction"
          @update:model-value="(dof: DofID | undefined) => dof !== undefined && applyInfluenceDefaults(dof)"
        >
          <v-btn :value="DofID.Dx" :disabled="!nodeBcs.has(DofID.Dx)" size="small" class="text-none"
            >R<sub>x</sub></v-btn
          >
          <v-btn :value="DofID.Dz" :disabled="!nodeBcs.has(DofID.Dz)" size="small" class="text-none"
            >R<sub>{{ appStore.axes.v }}</sub></v-btn
          >
          <v-btn :value="DofID.Ry" :disabled="!nodeBcs.has(DofID.Ry)" size="small" class="text-none"
            >M<sub>{{ appStore.axes.r }}</sub></v-btn
          >
        </v-btn-toggle>
        <v-col cols="12">
          <v-text-field
            v-model="fx"
            :label="`${mainLabel}x${mark}`"
            hide-details="auto"
            :rules="numberRules"
            :suffix="mainUnits"
            :disabled="loadType === 'displacement' && !nodeBcs.has(DofID.Dx)"
            @keydown="checkNumber($event)"
          />
        </v-col>

        <v-col cols="12">
          <v-text-field
            v-model="fz"
            :label="`${mainLabel}${appStore.axes.v}${mark}`"
            hide-details="auto"
            :rules="numberRules"
            :suffix="mainUnits"
            :disabled="loadType === 'displacement' && !nodeBcs.has(DofID.Dz)"
            @keydown="checkNumber($event)"
          />
        </v-col>

        <v-col cols="12">
          <v-text-field
            v-model="my"
            :label="`${momentLabel}${appStore.axes.r}`"
            hide-details="auto"
            :rules="numberRules"
            :suffix="momentUnits"
            :disabled="loadType === 'displacement' && !nodeBcs.has(DofID.Ry)"
            @keydown="checkNumber($event)"
          />
        </v-col>
      </v-row>
    </v-col>
  </v-row>
</template>

<script setup lang="ts">
import { DofID } from '@edubeam/fem';
import { checkNumber, numberRules } from '@/utils';
import Vector2DHelper from '../Vector2DHelper.vue';
import { useNodalLoadForm, type NodalLoadKind } from '@/components/dialogs/NodalLoadForm';

const nodeId = defineModel<string | number>('nodeId', { required: true });
const loadType = defineModel<NodalLoadKind>('loadType', { required: true });

defineProps<{
  disableNodeSelect?: boolean;
}>();

const {
  appStore,
  projectStore,
  nodeBcs,
  mainLabel,
  momentLabel,
  mainUnits,
  momentUnits,
  fx,
  fz,
  my,
  realFx,
  realFz,
  realMy,
  inNodeAxes,
  setInNodeAxes,
  turnedNode,
  mark,
  axesAngle,
  applyInfluenceDefaults,
  settled,
  setFromLoad,
  applyToLoad,
  createLoad,
} = useNodalLoadForm(loadType, nodeId);

defineExpose({ nodeBcs, applyInfluenceDefaults, setFromLoad, applyToLoad, createLoad });
</script>

<style scoped>
.axes-toggle {
  height: 30px;
}

.axes-toggle .v-btn {
  text-transform: none;
  letter-spacing: normal;
}

.axes-note {
  margin: 2px 0 0;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), 0.64);
}
</style>
