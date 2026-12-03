<#-- keycloak.v2 26.8's password-validation.ftl with its inline script moved to resources/js/ac-password-policy.js (IR946):
     the page then runs under a Content-Security-Policy without 'unsafe-inline'. Compare with the parent on a Keycloak upgrade. -->
<#macro templates>
    <template id="errorTemplate">
        <div class="${properties.kcFormHelperTextClass}" aria-live="polite">
            <div class="${properties.kcInputHelperTextClass}">
                <div class="${properties.kcInputHelperTextItemClass} ${properties.kcError}">
                    <ul class="${properties.kcInputErrorMessageClass}">
                    </ul>
                </div>
            </div>
        </div>
    </template>
    <template id="errorItemTemplate">
        <li></li>
    </template>
</#macro>

<#macro script field="">
    <#-- the policies as data, read by resources/js/ac-password-policy.js: a JSON block is not run, so the CSP allows it -->
    <script type="application/json" id="kc-password-policies" data-field="${field}">
        <#outputformat "plainText">
        [
            { "name": "length", "policy": { "value": ${passwordPolicies.length!-1}, "error": "${msg('invalidPasswordMinLengthMessage')?json_string}" } },
            { "name": "maxLength", "policy": { "value": ${passwordPolicies.maxLength!-1}, "error": "${msg('invalidPasswordMaxLengthMessage')?json_string}" } },
            { "name": "lowerCase", "policy": { "value": ${passwordPolicies.lowerCase!-1}, "error": "${msg('invalidPasswordMinLowerCaseCharsMessage')?json_string}" } },
            { "name": "upperCase", "policy": { "value": ${passwordPolicies.upperCase!-1}, "error": "${msg('invalidPasswordMinUpperCaseCharsMessage')?json_string}" } },
            { "name": "digits", "policy": { "value": ${passwordPolicies.digits!-1}, "error": "${msg('invalidPasswordMinDigitsMessage')?json_string}" } },
            { "name": "specialChars", "policy": { "value": ${passwordPolicies.specialChars!-1}, "error": "${msg('invalidPasswordMinSpecialCharsMessage')?json_string}" } }
        ]
        </#outputformat>
    </script>
    <script type="module" src="${url.resourcesPath}/js/ac-password-policy.js"></script>
</#macro>