<script setup lang="ts">
definePageMeta({ layout: 'default' })
</script>

<template>
	<UContainer class="flex min-h-screen items-center justify-center py-12">
		<AuthFlowCard initial-mode="signIn" />
	</UContainer>
</template>
