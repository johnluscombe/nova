// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { expect, test } from "vitest";
import NotificationMessage from "../../../src/components/application/NotificationMessage.vue";

test.each([
    ["Unable to open image.", false],
    ["Completed processing.\nOutput: /images/result.png", false],
    [
        'Traceback (most recent call last):\n  File "reader.py", line 42, in read\n    raise ValueError("bad image")\nValueError: bad image',
        true
    ],
    ['  File "reader.py", line 42, in read\n    open(source)', true],
    ["Error: failed\n    at read (/plugins/reader.js:42:3)", true],
    ["Error: failed\n    at /plugins/reader.js:42:3", true]
])(
    "notification text preserves formatting and detects diagnostic stacks: %s",
    (text, traceback) => {
        const wrapper = mount(NotificationMessage, { props: { text } });
        expect(wrapper.element.textContent).toBe(text);
        expect(wrapper.classes("is-traceback")).toBe(traceback);
        wrapper.unmount();
    }
);

test("notification messages remain plain text and update formatting when their content changes", async () => {
    const wrapper = mount(NotificationMessage, {
        props: {
            text: 'Traceback (most recent call last):\n  <script>alert("bad")</script>'
        }
    });
    expect(wrapper.find("script").exists()).toBe(false);
    await wrapper.setProps({ text: "Recovered" } as Partial<
        InstanceType<typeof NotificationMessage>["$props"]
    >);
    expect(wrapper.classes("is-traceback")).toBe(false);
    expect(wrapper.text()).toBe("Recovered");
    wrapper.unmount();
});
